package com.patrickreynolds.focustracker

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException

/** 0.9.2: a widget tap shows at once (TapPlan.apply), is sent later, and is tried again only when that is harmless. */
class TapPlanTest {
    private fun status(vararg items: String) =
        """{"day":"2026-12-01","today_list":{"items":[${items.joinToString(",")}]}}"""
    private fun item(kind: String, id: String, progress: String? = null) =
        """{"kind":"$kind","id":"$id","title":"$id","progress":${progress?.let { "\"$it\"" } ?: "null"},"late":null,"can_skip":true}"""
    private fun tap(action: String, kind: String, id: String, mode: String? = "personal", at: Long = 0L) = Tap("k-$id-$action", action, kind, id, mode, at)
    private fun items(json: String) = JSONObject(json).getJSONObject("today_list").getJSONArray("items").let { a -> (0 until a.length()).map { a.getJSONObject(it) } }

    @Test fun aTickedToDoOrCardLeavesTheListAtOnce() {
        val s = status(item("todo", "t1"), item("card", "c1"), item("habit", "h1"))
        assertEquals(listOf("c1", "h1"), items(TapPlan.apply(s, tap("todo", "todo", "t1"))!!).map { it.getString("id") })
        assertEquals(listOf("t1", "h1"), items(TapPlan.apply(s, tap("card", "card", "c1"))!!).map { it.getString("id") })
    }

    @Test fun notTodayLeavesTheListForEveryKind() {
        val s = status(item("todo", "t1"), item("habit", "h1", "1/3"))
        assertEquals(listOf("t1"), items(TapPlan.apply(s, tap("nottoday", "habit", "h1"))!!).map { it.getString("id") })
        assertEquals(listOf("h1"), items(TapPlan.apply(s, tap("nottoday", "todo", "t1"))!!).map { it.getString("id") })
    }

    @Test fun aHabitSessionCountsOneMoreAndIsDoneAtItsTarget() {
        fun after(progress: String?) = items(TapPlan.apply(status(item("habit", "h1", progress)), tap("habit", "habit", "h1"))!!).single()
        after("1/3").let { assertEquals("2/3", it.getString("progress")); assertFalse(it.optString("state") == "done") }
        after("2/3").let { assertEquals("3/3", it.getString("progress")); assertEquals("done", it.getString("state")) }
        after(null).let { assertEquals("done", it.getString("state")) } // a target of 1
        after("0/3 wk").let { assertEquals("1/3 wk", it.getString("progress")); assertEquals("done", it.getString("state")) } // done for today
    }

    @Test fun theDrawnHabitIsDoneAndMutedAfterItsLastSession() {
        val s = Status.parse(JSONObject(TapPlan.apply(status(item("habit", "h1")), tap("habit", "habit", "h1"))!!))
        assertTrue(s.items.single().done)
    }

    @Test fun aTapOnSomethingNotInTheListChangesNothing() {
        assertNull(TapPlan.apply(status(item("todo", "t1")), tap("todo", "todo", "gone")))
        assertNull(TapPlan.apply(status(item("todo", "same")), tap("card", "card", "same"))) // same id, other kind
    }

    @Test fun waitingTapsAreDrawnOnTopOfAFreshStatusInTheirOwnProfileUntilTheyAreOld() {
        val s = status(item("todo", "t1"), item("todo", "t2"), item("todo", "t3"))
        val taps = listOf(tap("todo", "todo", "t1", at = 1_000), tap("todo", "todo", "t2", mode = "work", at = 1_000), tap("todo", "todo", "t3", at = 0))
        val now = TapPlan.PENDING_MS + 500
        assertEquals(listOf("t2", "t3"), items(TapPlan.overlay(s, taps, "personal", now)).map { it.getString("id") })
    }

    @Test fun aStateTapIsTriedAgainAfterAnyNetworkFailureUpToTheLimit() {
        assertTrue(TapPlan.retry(tap("todo", "todo", "t1"), SocketTimeoutException("timeout"), 0))
        assertTrue(TapPlan.retry(tap("nottoday", "habit", "h1"), IOException("reset"), 3))
        assertFalse(TapPlan.retry(tap("card", "card", "c1"), IOException("reset"), TapPlan.MAX_ATTEMPTS - 1))
    }

    @Test fun aHabitSessionIsTriedAgainOnlyWhenTheServerNeverGotIt() {
        val h = tap("habit", "habit", "h1")
        assertTrue(TapPlan.retry(h, ConnectException("refused"), 0))
        assertTrue(TapPlan.retry(h, SocketTimeoutException("failed to connect to example after 10000ms"), 0))
        assertFalse(TapPlan.retry(h, SocketTimeoutException("timeout"), 0)) // sent, maybe counted: never twice
    }

    @Test fun aServerRefusalIsNeverTriedAgain() {
        assertFalse(TapPlan.retry(tap("todo", "todo", "t1"), ApiException(404, "Not found"), 0))
    }

    @Test fun eachTapSendsTheRequestTheServerExpects() {
        assertEquals("/api/todos/t1/tick", tap("todo", "todo", "t1").path())
        assertEquals("/api/tasks/c1/tick", tap("card", "card", "c1").path())
        assertEquals("/api/habits/h1/check", tap("habit", "habit", "h1").path())
        assertEquals(1, tap("habit", "habit", "h1").body().getInt("add"))
        assertEquals("/api/habits/h1/not-today", tap("nottoday", "habit", "h1").path())
        tap("nottoday", "card", "c1").let { assertEquals("/api/today/not-today", it.path()); assertEquals("card", it.body().getString("kind")) }
    }
}
