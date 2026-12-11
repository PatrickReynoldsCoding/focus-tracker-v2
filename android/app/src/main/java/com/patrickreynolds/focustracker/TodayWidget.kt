package com.patrickreynolds.focustracker

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.util.Log
import android.view.View
import android.widget.RemoteViews
import androidx.core.widget.RemoteViewsCompat
import org.json.JSONObject
import kotlin.concurrent.thread

/**
 * The Today widget: the Today list (the to-dos, cards and habits left today), in the widget's own profile, chosen in
 * its settings (WidgetSetupActivity; 0.5.0, D51). No top bar (D71): the list starts at the very top, and three small
 * the logo in the top-left opens the focus project in the app; ⚙ and + float in the top-right: settings, add a to-do.
 * Habits are tiles, two to a row at every width, under category headings that fold (remembered per widget); to-dos and
 * cards are one line each, below the habits or above them (a setting), with a divider between. Tap a to-do or card to
 * tick it, a habit tile to count a session, ✕ to put it off for today (Not today).
 */
class TodayWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        WidgetTicker.start(context) // placed, redrawn every 30 minutes, or after the phone starts: keep the minute tick going
        val pending = goAsync()
        thread {
            try {
                drawSaved(context, ids) // something on screen at once, even when the server is slow
                refresh(context, ids)
            } finally { pending.finish() }
        }
    }

    /** Resized: redraw so the compact layout switches on or off. */
    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, newOptions: android.os.Bundle) {
        val pending = goAsync()
        thread { try { drawSaved(context, intArrayOf(id)) } finally { pending.finish() } }
    }

    override fun onDeleted(context: Context, ids: IntArray) { ids.forEach { WidgetStore(context).forget(it) } }

    override fun onEnabled(context: Context) {
        RefreshWorker.schedule(context)
        WidgetTicker.start(context)
    }

    /** The last widget of this kind was removed: the minute tick stops when no other kind is placed either. */
    override fun onDisabled(context: Context) = WidgetTicker.stopIfNone(context)

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        val action = intent.getStringExtra(EXTRA_ACTION) ?: return
        val widgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        if (action == "pinned") { pinned(context, widgetId, intent.getStringExtra(EXTRA_MODE)); return }
        val id = intent.getStringExtra(EXTRA_ID)
        if (action == FOLD) { fold(context, widgetId, id); return }
        val pending = goAsync()
        thread {
            try {
                // The widget's own profile (sent with the tap), so a tap never lands in another profile.
                val mode = intent.getStringExtra(EXTRA_MODE)?.ifEmpty { null } ?: WidgetProfile.of(WidgetStore(context).config(widgetId))
                if (action in Tap.ACTIONS && id != null && mode != null) {
                    tapped(context, Tap.new(action, intent.getStringExtra(EXTRA_KIND) ?: "todo", id, mode, System.currentTimeMillis()))
                } else if (action == "refresh") refresh(context)
            } catch (e: Exception) {
                Log.w("TodayWidget", "tap $action failed", e)
            } finally {
                pending.finish()
            }
        }
    }

    /**
     * Shown at once, sent later (0.9.2): the tap is drawn on every Today widget of its profile from the saved status,
     * and its request queued ([TapWorker]), so the broadcast ends in a moment and the next tap is never stuck behind it.
     */
    private fun tapped(context: Context, tap: Tap) {
        PendingTaps(context).add(tap)
        val store = WidgetStore(context)
        val same = ids(context).filter { WidgetProfile.of(store.config(it)) == tap.mode }
        for (w in same) store.saved(w)?.let { text -> TapPlan.apply(text, tap)?.let { store.save(w, it, store.savedAt(w)) } }
        drawSaved(context, same.toIntArray(), note = null)
        TapWorker.send(context, tap)
    }

    /** Folding is the widget's own business: redraw from the saved status, with no network. */
    private fun fold(context: Context, widgetId: Int, groupId: String?) {
        if (groupId == null) return
        val pending = goAsync()
        thread {
            try {
                WidgetStore(context).toggleFold(widgetId, groupId)
                drawSaved(context, intArrayOf(widgetId), note = null)
            } finally { pending.finish() }
        }
    }

    /** Added with "Add widget" in the app (MainActivity.pinWidget): the app's open profile, unless its settings already chose one. */
    private fun pinned(context: Context, widgetId: Int, mode: String?) {
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID || mode.isNullOrEmpty()) return
        val store = WidgetStore(context)
        if (store.config(widgetId) == null) store.setConfig(widgetId, WidgetConfig(mode = mode))
        val pending = goAsync()
        thread { try { refresh(context, intArrayOf(widgetId)) } finally { pending.finish() } }
    }

    companion object {
        const val EXTRA_ACTION = "ft.action"
        private const val FOLD = "fold"
        /** widget_group, widget_tiles (or _narrow), widget_item (or _narrow), widget_divider. */
        private const val VIEW_TYPES = 4
        const val EXTRA_ID = "ft.id"
        const val EXTRA_KIND = "ft.kind"
        const val EXTRA_MODE = "ft.mode"
        const val STATUS_PATH = "/api/status?client=android"

        /** The broadcast MainActivity.pinWidget asks Android to send once the widget is placed. */
        fun pinnedCallback(context: Context, mode: String): PendingIntent =
            PendingIntent.getBroadcast(
                context, 8,
                Intent(context, TodayWidget::class.java).putExtra(EXTRA_ACTION, "pinned").putExtra(EXTRA_MODE, mode),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE, // Android adds the widget's id
            )

        private fun broadcast(context: Context, widgetId: Int, action: String, n: Int, mode: String?): PendingIntent =
            PendingIntent.getBroadcast(
                context, WidgetDraw.code(widgetId, n),
                Intent(context, TodayWidget::class.java).putExtra(EXTRA_ACTION, action).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId)
                    .apply { if (mode != null) putExtra(EXTRA_MODE, mode) },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )

        fun ids(context: Context): IntArray = AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, TodayWidget::class.java))

        /**
         * Fetch each widget's profile's status (once per profile) and redraw those Today widgets. Blocking: call off the
         * main thread. When the server does not answer in time (or answers something unreadable), the widget's saved status
         * is drawn with a note saying why and when it was saved, so it never just times out or shows an empty list.
         */
        fun refresh(context: Context, ids: IntArray = ids(context)) {
            val prefs = Prefs(context)
            val store = WidgetStore(context)
            migrate(prefs, store, ids)
            val taps = PendingTaps(context).all()
            for (id in ids) if (WidgetProfile.of(store.config(id)) == null) draw(context, id, null, Result.failure(NoProfile()), null)
            WidgetProfile.byProfile(ids) { store.config(it) }.map { (mode, widgets) ->
                thread {
                    val fresh: Result<String> = if (prefs.ready) runCatching {
                        // Taps not sent yet stay drawn on top, so the minute redraw never brings a ticked item back.
                        TapPlan.overlay(Api(prefs, fast = true, mode = mode).get(STATUS_PATH), taps, mode, System.currentTimeMillis()).also { Status.parse(JSONObject(it)) }
                    } else Result.failure(IllegalStateException("Open the app to connect"))
                    fresh.onSuccess { text -> widgets.forEach { store.save(it, text) }; runCatching { learnLabels(prefs, mode) } }
                    for (id in widgets) {
                        val error = fresh.exceptionOrNull()
                        val saved = if (error != null && !WidgetProfile.isRemoved(error)) savedStatus(store, id) else null
                        when {
                            error == null -> draw(context, id, mode, Result.success(Status.parse(JSONObject(fresh.getOrThrow()))), null)
                            saved != null -> draw(context, id, mode, Result.success(saved), TodayText.failure(error, savedTime(store, id)))
                            else -> draw(context, id, mode, Result.failure(error), null)
                        }
                    }
                }
            }.forEach { it.join() }
        }

        /** Once: Today widgets placed before 0.5.0 keep the profile they used last (WidgetProfile.migrate), with its saved status. */
        private fun migrate(prefs: Prefs, store: WidgetStore, ids: IntArray) {
            if (prefs.todayWidgetsMigrated) return
            val saved = prefs.cachedStatus.takeIf { it.isNotEmpty() }
            val savedMode = saved?.let { runCatching { Status.parse(JSONObject(it)).mode }.getOrNull() }
            val plan = WidgetProfile.migrate(ids, { store.config(it) != null }, prefs.appProfile, savedMode) {
                if (!prefs.ready) null else runCatching { JSONObject(Api(prefs, fast = true).get("/api/profiles")).optString("default") }.getOrNull()
            } ?: return // not known yet: drawn as "choose a profile" this time, tried again next time
            for ((id, mode) in plan) {
                store.setConfig(id, WidgetConfig(mode = mode))
                if (saved != null && savedMode == mode) store.save(id, saved, prefs.cachedAt)
            }
            prefs.todayWidgetsMigrated = true
        }

        /** Keep the profiles' labels (for "Nothing left today in Work"); asked only for a profile not seen before. */
        private fun learnLabels(prefs: Prefs, mode: String) {
            if (TodayProfile.labels(prefs.profileLabels).containsKey(mode)) return
            prefs.profileLabels = Api(prefs, fast = true).get("/api/profiles")
        }

        /** Redraw from the saved statuses, without the network. */
        private fun drawSaved(context: Context, ids: IntArray, note: String? = "Updating…") {
            val store = WidgetStore(context)
            for (id in ids) {
                val mode = WidgetProfile.of(store.config(id)) ?: continue
                savedStatus(store, id)?.let { draw(context, id, mode, Result.success(it), note) }
            }
        }

        private fun savedStatus(store: WidgetStore, id: Int): Status? =
            store.saved(id)?.let { text -> runCatching { Status.parse(JSONObject(text)) }.getOrNull() }

        private fun savedTime(store: WidgetStore, id: Int): String =
            java.text.DateFormat.getTimeInstance(java.text.DateFormat.SHORT).format(java.util.Date(store.savedAt(id)))

        private fun draw(context: Context, id: Int, mode: String?, status: Result<Status>, note: String?) =
            AppWidgetManager.getInstance(context).updateAppWidget(id, views(context, id, mode, status, note))

        private class NoProfile : Exception(WidgetProfile.CHOOSE)

        /** The views of one habit tile in widget_tiles.xml (three slots a row; the layout comes in three sizes). */
        private data class TileIds(val tile: Int, val icon: Int, val emoji: Int, val text: Int, val name: Int, val detail: Int, val skip: Int)
        private val TILE_IDS = listOf(
            TileIds(R.id.tile1, R.id.ico1, R.id.emo1, R.id.txt1, R.id.name1, R.id.detail1, R.id.skip1),
            TileIds(R.id.tile2, R.id.ico2, R.id.emo2, R.id.txt2, R.id.name2, R.id.detail2, R.id.skip2),
            TileIds(R.id.tile3, R.id.ico3, R.id.emo3, R.id.txt3, R.id.name3, R.id.detail3, R.id.skip3),
        )

        private fun tilesLayout(size: String) = when (size) {
            WidgetConfig.SIZE_COMPACT -> R.layout.widget_tiles_compact
            WidgetConfig.SIZE_FULL -> R.layout.widget_tiles_full
            else -> R.layout.widget_tiles
        }

        /** The drawable of a symbol ("s:pill") or language ("l:rust") icon, 0 when it is neither or is not bundled. */
        private fun iconDrawable(context: Context, icon: String?): Int {
            if (icon == null || icon.length < 3 || icon[1] != ':') return 0
            val prefix = if (icon[0] == 's') "hi_s_" else if (icon[0] == 'l') "hi_l_" else return 0
            return context.resources.getIdentifier(prefix + icon.substring(2), "drawable", context.packageName)
        }

        private fun views(context: Context, widgetId: Int, mode: String?, result: Result<Status>, note: String?): RemoteViews {
            val width = WidgetDraw.width(context, widgetId)
            val narrow = width == WidgetSizes.Width.NARROW // 2 cells: its own layouts, smaller header, icons and text
            val v = RemoteViews(context.packageName, if (narrow) R.layout.widget_today_narrow else R.layout.widget_today)
            if (width == WidgetSizes.Width.COMPACT) {
                val pad = (10 * context.resources.displayMetrics.density).toInt()
                v.setViewPadding(android.R.id.background, pad, pad, pad, pad)
            }
            // Quick add follows the app's open profile (owner, 0.5.0).
            v.setOnClickPendingIntent(R.id.add, PendingIntent.getActivity(
                context, 3, Intent(context, QuickAddActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            ))
            val settings = WidgetDraw.settings(context, widgetId)
            v.setOnClickPendingIntent(R.id.settings, settings)
            // Opening the app from the widget opens it in the widget's profile (the app switches to it; no widget changes).
            fun open(fragment: String, n: Int) = WidgetDraw.openApp(context, widgetId, n, fragment, mode)
            /** Under the list, only when there is one: Updating…, Offline · saved 10:42. */
            fun showNote(text: String?) {
                v.setTextViewText(R.id.note, text ?: "")
                v.setViewVisibility(R.id.note, if (text.isNullOrEmpty()) View.GONE else View.VISIBLE)
            }
            val s = result.getOrElse { e ->
                val choose = e is NoProfile || WidgetProfile.isRemoved(e)
                v.setTextViewText(R.id.empty, when {
                    e is NoProfile -> WidgetProfile.CHOOSE
                    choose -> WidgetProfile.REMOVED
                    else -> "${TodayText.noList(e)} · tap to try again"
                })
                showNote(null)
                v.setOnClickPendingIntent(R.id.open, open("/today", 1))
                v.setOnClickPendingIntent(R.id.empty, if (choose) settings else broadcast(context, widgetId, "refresh", 2, mode))
                RemoteViewsCompat.setRemoteAdapter(context, v, widgetId, R.id.list, RemoteViewsCompat.RemoteCollectionItems.Builder().build())
                return v
            }
            v.setOnClickPendingIntent(R.id.open, open(if (s.focusId != null) "/p/${s.focusId}" else "/today", 1))
            showNote(note)
            val items = RemoteViewsCompat.RemoteCollectionItems.Builder().setHasStableIds(true).setViewTypeCount(VIEW_TYPES)
            fun fillIn(id: String) = Intent().putExtra(EXTRA_ID, id).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId)
                .apply { if (mode != null) putExtra(EXTRA_MODE, mode) }
            /** Tap = tick (or count a session); ✕ = Not today. Each view its own fill-in intent, so a tap on ✕ does not tick. */
            fun taps(row: RemoteViews, item: Status.Item, body: Int, skip: Int) {
                val base = fillIn(item.id).putExtra(EXTRA_KIND, item.kind)
                if (!item.done) row.setOnClickFillInIntent(body, Intent(base).putExtra(EXTRA_ACTION, TodayText.tickAction(item.kind)))
                row.setOnClickFillInIntent(skip, Intent(base).putExtra(EXTRA_ACTION, "nottoday"))
            }
            val store = WidgetStore(context)
            val cfg = store.config(widgetId)
            fun rowViews(layout: Int) = RemoteViews(context.packageName, layout)
            fun heading(h: TodayRows.Heading): RemoteViews {
                val row = rowViews(R.layout.widget_group)
                row.setTextViewText(R.id.title, TodayRows.headingText(h))
                row.setTextViewText(R.id.detail, TodayRows.headingCount(h))
                row.setOnClickFillInIntent(R.id.row, fillIn(h.groupId).putExtra(EXTRA_ACTION, FOLD))
                return row
            }
            fun tiles(t: TodayRows.Tiles): RemoteViews {
                val row = rowViews(tilesLayout(cfg?.tileSize ?: WidgetConfig.SIZE_MEDIUM))
                val perRow = (cfg?.tilesPerRow ?: 2).coerceIn(1, 3)
                val show = cfg?.tileShow ?: WidgetConfig.SHOW_BOTH
                TILE_IDS.forEachIndexed { n, ids ->
                    val habit = t.habits.getOrNull(n)
                    // Set every time: the list reuses row views, so a half hidden for an earlier row would stay hidden.
                    row.setViewVisibility(ids.tile, when { n >= perRow -> View.GONE; habit == null -> View.INVISIBLE; else -> View.VISIBLE })
                    if (habit == null || n >= perRow) return@forEachIndexed
                    val drawable = iconDrawable(context, habit.icon)
                    val emoji = habit.icon?.takeIf { it.startsWith("e:") }?.substring(2)
                    val hasIcon = drawable != 0 || emoji != null
                    val iconOnly = show == WidgetConfig.SHOW_ICON && hasIcon
                    val withIcon = show != WidgetConfig.SHOW_TEXT && hasIcon
                    row.setViewVisibility(ids.icon, if (withIcon && drawable != 0) View.VISIBLE else View.GONE)
                    if (withIcon && drawable != 0) row.setImageViewResource(ids.icon, drawable)
                    row.setViewVisibility(ids.emoji, if (withIcon && emoji != null) View.VISIBLE else View.GONE)
                    if (withIcon && emoji != null) row.setTextViewText(ids.emoji, emoji)
                    row.setViewVisibility(ids.text, if (iconOnly) View.GONE else View.VISIBLE)
                    row.setTextViewText(ids.name, TodayRows.tileName(habit))
                    row.setTextColor(ids.name, context.getColor(if (habit.done) R.color.muted else R.color.fg))
                    val detail = TodayRows.detail(habit)
                    row.setTextViewText(ids.detail, detail ?: "")
                    row.setViewVisibility(ids.detail, if (detail == null) View.GONE else View.VISIBLE)
                    taps(row, habit, ids.tile, ids.skip)
                }
                return row
            }
            fun entry(item: Status.Item): RemoteViews {
                val row = rowViews(if (narrow) R.layout.widget_item_narrow else R.layout.widget_item)
                // A done habit in the List look: ✓ and dimmed, as its tile would be.
                row.setTextViewText(R.id.mark, if (item.done) "✓" else TodayText.mark(item.kind))
                val listDrawable = if (cfg?.tileShow != WidgetConfig.SHOW_TEXT && item.kind == "habit") iconDrawable(context, item.icon) else 0
                val listEmoji = if (cfg?.tileShow != WidgetConfig.SHOW_TEXT && item.kind == "habit") item.icon?.takeIf { it.startsWith("e:") }?.substring(2) else null
                row.setViewVisibility(R.id.icon, if (listDrawable != 0) View.VISIBLE else View.GONE)
                if (listDrawable != 0) row.setImageViewResource(R.id.icon, listDrawable)
                row.setTextViewText(R.id.title, if (listEmoji != null) "$listEmoji ${item.title}" else item.title)
                row.setTextColor(R.id.title, context.getColor(if (item.done) R.color.muted else R.color.fg))
                val detail = TodayRows.detail(item) // a habit's progress; no "From <date>" on a to-do or card
                row.setTextViewText(R.id.detail, detail ?: "")
                row.setViewVisibility(R.id.detail, if (detail == null) View.GONE else View.VISIBLE)
                taps(row, item, R.id.row, R.id.skip)
                return row
            }
            fun divider(d: TodayRows.Divider): RemoteViews =
                rowViews(R.layout.widget_divider).apply { setTextViewText(R.id.title, d.label) }
            TodayRows.of(s.items, s.habitGroups, store.folded(widgetId), cfg?.todosFirst == true, cfg?.habitList != true, cfg?.groupBy ?: WidgetConfig.GROUP_CATEGORY, cfg?.tilesPerRow ?: 2).forEachIndexed { n, r ->
                items.addItem(
                    n.toLong(),
                    when (r) {
                        is TodayRows.Heading -> heading(r)
                        is TodayRows.Tiles -> tiles(r)
                        is TodayRows.Entry -> entry(r.item)
                        is TodayRows.Divider -> divider(r)
                    },
                )
            }
            RemoteViewsCompat.setRemoteAdapter(context, v, widgetId, R.id.list, items.build())
            v.setTextViewText(R.id.empty, TodayProfile.emptyText(mode ?: s.mode, TodayProfile.labels(Prefs(context).profileLabels)))
            v.setOnClickPendingIntent(R.id.empty, null)
            v.setEmptyView(R.id.list, R.id.empty)
            v.setPendingIntentTemplate(
                R.id.list,
                PendingIntent.getBroadcast(context, WidgetDraw.code(widgetId, 7), Intent(context, TodayWidget::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE),
            )
            return v
        }
    }
}
