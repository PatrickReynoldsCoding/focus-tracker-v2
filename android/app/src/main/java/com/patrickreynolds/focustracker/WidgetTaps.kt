package com.patrickreynolds.focustracker

import android.content.Context
import android.os.Build
import android.os.Handler
import android.util.Log
import android.widget.Toast
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * A tap on the Today widget (0.9.2): tick a to-do or card, count a habit session, or Not today. The widget changes at
 * once (the saved status, edited as the server will), and the request goes later, in [TapWorker], so a slow network never
 * freezes the widget. Until the request is sent, each fresh status is drawn with the tap on top ([PendingTaps]).
 */
data class Tap(val key: String, val action: String, val kind: String, val id: String, val mode: String?, val at: Long) {
    fun json(): JSONObject = JSONObject().put("key", key).put("action", action).put("kind", kind).put("id", id).put("mode", mode ?: "").put("at", at)

    fun data(): Data = Data.Builder().putString("key", key).putString("action", action).putString("kind", kind).putString("id", id)
        .putString("mode", mode ?: "").putLong("at", at).build()

    /** The request the server needs for this tap. */
    fun path(): String = when (action) {
        "todo" -> "/api/todos/$id/tick"
        "card" -> "/api/tasks/$id/tick"
        "habit" -> "/api/habits/$id/check"
        else -> if (kind == "habit") "/api/habits/$id/not-today" else "/api/today/not-today"
    }

    fun body(): JSONObject = when (action) {
        "todo", "card" -> JSONObject().put("done", true)
        "habit" -> JSONObject().put("add", 1)
        else -> if (kind == "habit") JSONObject().put("on", true) else JSONObject().put("kind", kind).put("id", id).put("on", true)
    }

    companion object {
        val ACTIONS = setOf("todo", "card", "habit", "nottoday")

        fun new(action: String, kind: String, id: String, mode: String?, now: Long): Tap = Tap(UUID.randomUUID().toString(), action, kind, id, mode, now)

        fun from(o: JSONObject): Tap = Tap(o.getString("key"), o.getString("action"), o.getString("kind"), o.getString("id"), o.optString("mode").ifEmpty { null }, o.optLong("at"))

        fun from(d: Data): Tap? {
            val key = d.getString("key") ?: return null
            return Tap(key, d.getString("action") ?: return null, d.getString("kind") ?: "todo", d.getString("id") ?: return null,
                d.getString("mode")?.ifEmpty { null }, d.getLong("at", 0L))
        }
    }
}

/** What a tap does to a status, and whether a failed send is tried again. Pure, so it is unit-tested. */
object TapPlan {
    /** Tries before giving up (about two minutes with the 10 s linear back-off). */
    const val MAX_ATTEMPTS = 5
    /** A tap not sent by then (its worker died) stops being drawn on top. */
    const val PENDING_MS = 10 * 60_000L

    /**
     * The status JSON as the server will have it once [tap] is sent, or null when the tap changes nothing in it.
     * Ticked, or put off: gone from the list. A habit session: one more ("1/3" → "2/3"), done at its target.
     */
    fun apply(json: String, tap: Tap): String? = runCatching {
        val o = JSONObject(json)
        var changed = false
        o.optJSONObject("today_list")?.let { list ->
            val items = list.optJSONArray("items") ?: return@let
            val keep = JSONArray()
            for (i in 0 until items.length()) {
                val item = items.getJSONObject(i)
                if (item.optString("id") != tap.id || item.optString("kind", "todo") != tap.kind) { keep.put(item); continue }
                changed = true
                if (tap.action == "habit") keep.put(counted(item))
            }
            list.put("items", keep)
        }
        o.optJSONArray("todos_due")?.let { todos ->
            if (tap.kind != "todo") return@let
            val keep = JSONArray()
            for (i in 0 until todos.length()) todos.getJSONObject(i).let { if (it.optString("id") == tap.id) changed = true else keep.put(it) }
            o.put("todos_due", keep)
        }
        o.optJSONArray("habits_left")?.let { habits ->
            if (tap.kind != "habit") return@let
            val keep = JSONArray()
            for (i in 0 until habits.length()) {
                val h = habits.getJSONObject(i)
                if (h.optString("id") != tap.id) { keep.put(h); continue }
                changed = true
                val left = h.optInt("left") - 1
                if (tap.action == "habit" && left > 0) keep.put(h.put("left", left))
            }
            o.put("habits_left", keep)
        }
        if (changed) o.toString() else null
    }.getOrNull()

    /** A Today list habit with one more session (src/core/today-list.ts habitItem): "a/b" daily, "a/b wk" weekly. */
    private fun counted(item: JSONObject): JSONObject {
        val progress = if (item.isNull("progress")) "" else item.optString("progress")
        if (progress.isEmpty()) return item.put("state", "done") // a target of 1
        val m = Regex("""^(\d+)/(\d+)( wk)?$""").find(progress) ?: return item
        val target = m.groupValues[2].toInt()
        val done = minOf(m.groupValues[1].toInt() + 1, target)
        val weekly = m.groupValues[3].isNotEmpty()
        item.put("progress", "$done/$target${if (weekly) " wk" else ""}")
        if (weekly || done >= target) item.put("state", "done")
        return item
    }

    /** The status with every tap still waiting for [mode] on top (oldest first). */
    fun overlay(json: String, taps: List<Tap>, mode: String?, now: Long): String =
        taps.filter { it.mode == mode && now - it.at < PENDING_MS }.fold(json) { text, tap -> apply(text, tap) ?: text }

    /**
     * Try a failed send again? Ticking a to-do or card and Not today set a state, so a repeat is harmless. A habit
     * session adds one: tried again only when the request surely never reached the server (no connection made).
     */
    fun retry(tap: Tap, error: Throwable, attempt: Int): Boolean {
        if (attempt + 1 >= MAX_ATTEMPTS || error !is IOException) return false
        if (tap.action != "habit") return true
        return error is ConnectException || error is UnknownHostException || error is NoRouteToHostException ||
            (error is SocketTimeoutException && error.message.orEmpty().contains("connect", ignoreCase = true))
    }
}

/** The taps not sent yet, kept in private app storage so the minute redraw keeps drawing them. */
class PendingTaps(context: Context) {
    private val p = context.getSharedPreferences("widget-taps", Context.MODE_PRIVATE)

    fun all(): List<Tap> = synchronized(LOCK) {
        runCatching { JSONArray(p.getString("pending", "[]")).let { a -> (0 until a.length()).map { Tap.from(a.getJSONObject(it)) } } }.getOrDefault(emptyList())
    }

    fun add(tap: Tap) = synchronized(LOCK) { write(all().filter { System.currentTimeMillis() - it.at < TapPlan.PENDING_MS } + tap) }

    fun remove(key: String) = synchronized(LOCK) { write(all().filter { it.key != key }) }

    private fun write(taps: List<Tap>) {
        p.edit().putString("pending", JSONArray().apply { taps.forEach { put(it.json()) } }.toString()).commit()
    }

    private companion object { val LOCK = Any() }
}

/** Sends one widget tap, as soon as there is a network; tries again a few times (see [TapPlan.retry]), then redraws the widgets. */
class TapWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val tap = Tap.from(inputData) ?: return Result.success()
        val prefs = Prefs(applicationContext)
        val pending = PendingTaps(applicationContext)
        if (!prefs.ready) { pending.remove(tap.key); return Result.success() }
        try {
            Api(prefs, mode = tap.mode).post(tap.path(), tap.body())
        } catch (e: Exception) {
            Log.w(TAG, "tap ${tap.action} failed (try ${runAttemptCount + 1})", e)
            if (TapPlan.retry(tap, e, runAttemptCount)) return Result.retry()
            pending.remove(tap.key)
            Handler(applicationContext.mainLooper).post {
                Toast.makeText(applicationContext, "Focus Tracker: not saved (${e.message})", Toast.LENGTH_LONG).show()
            }
        }
        pending.remove(tap.key)
        RefreshWorker.refreshWidgets(applicationContext)
        return Result.success()
    }

    companion object {
        private const val TAG = "TodayWidget"

        /** Queue [tap]'s request. Expedited where Android allows it without a notification (12+), so it goes at once. */
        fun send(context: Context, tap: Tap) {
            val request = OneTimeWorkRequestBuilder<TapWorker>()
                .setInputData(tap.data())
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.LINEAR, 10, TimeUnit.SECONDS)
                .apply { if (Build.VERSION.SDK_INT >= 31) setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST) }
                .build()
            WorkManager.getInstance(context).enqueue(request)
        }
    }
}
