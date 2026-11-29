package com.patrickreynolds.focustracker

import org.json.JSONException

/** The Today widget's words that do not need Android, so the unit tests can check them. */
object TodayText {
    /** The note under the title when the server did not give a usable answer and the saved status is drawn instead. */
    fun failure(e: Throwable, savedAt: String): String = when (e) {
        is ApiException -> "${e.message} · saved $savedAt"
        is JSONException -> "Could not read the server’s answer · saved $savedAt"
        else -> "Offline · saved $savedAt"
    }

    /** The message when nothing was ever saved (the list area says this, not "Nothing left"). */
    fun noList(e: Throwable): String = when (e) {
        is ApiException -> e.message ?: "The tracker refused"
        is JSONException -> "Could not read the server’s answer"
        is IllegalStateException -> e.message ?: "Open the app to connect"
        else -> "Cannot reach the tracker"
    }

    /**
     * The short line under the title (D71: the widget has no session row or Start button): a running session's time and
     * pomodoro, then `note` (Updating…, Offline · saved …). Null when there is neither. Redrawn every minute (D69).
     */
    fun headerLine(session: Status.Session?, note: String?, narrow: Boolean): String? =
        listOfNotNull(session?.let { sessionLine(it, narrow) }, note?.ifEmpty { null }).joinToString(" · ").ifEmpty { null }

    fun sessionLine(s: Status.Session, narrow: Boolean): String {
        val time = minutes(s.elapsedSeconds)
        val phase = s.pomodoroPhase
        val left = s.pomodoroSecondsLeft
        return when {
            s.paused -> "Paused · $time"
            s.waitingFor == "break" -> if (narrow) "$time · break time" else "Session $time · time for a break"
            s.waitingFor != null -> if (narrow) "$time · break over" else "Session $time · break over"
            phase != null && left != null -> "${if (narrow) "" else "Session "}$time · ${if (phase == "break") "Break" else "Work"} ${left / 60} min${if (narrow) "" else " left"}"
            else -> "Session $time"
        }
    }

    private fun minutes(seconds: Long): String {
        val m = seconds / 60
        return if (m < 60) "$m min" else "${m / 60} h ${m % 60} min"
    }

    fun mark(kind: String): String = if (kind == "habit") "+" else "☐"

    /** The broadcast a tap on an item sends (TodayWidget.onReceive). */
    fun tickAction(kind: String): String = when (kind) {
        "habit" -> "habit"
        "card" -> "card"
        else -> "todo"
    }
}
