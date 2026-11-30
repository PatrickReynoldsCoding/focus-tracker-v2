package com.patrickreynolds.focustracker

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.IOException
import java.net.SocketTimeoutException

/** 0.9.1: a widget tap retries once, only when doing it twice is harmless. */
class TapRetryTest {
    @Test fun onlyIdempotentTapsAreRetryable() {
        assertTrue(TodayWidget.TapRetry.retryable("todo"))
        assertTrue(TodayWidget.TapRetry.retryable("card"))
        assertTrue(TodayWidget.TapRetry.retryable("nottoday", "todo"))
        assertTrue(TodayWidget.TapRetry.retryable("nottoday", "card"))
        assertFalse(TodayWidget.TapRetry.retryable("nottoday", "habit"))
        assertFalse(TodayWidget.TapRetry.retryable("habit"))
        assertFalse(TodayWidget.TapRetry.retryable("refresh"))
    }

    @Test fun aRetryableTapIsSentASecondTimeAfterAnIoFailure() {
        var sent = 0
        TodayWidget.TapRetry.run("todo", "todo") { if (++sent == 1) throw SocketTimeoutException("timeout") }
        assertEquals(2, sent)
    }

    @Test fun aHabitCheckIsNeverSentTwice() {
        var sent = 0
        try {
            TodayWidget.TapRetry.run("habit", "habit") { sent++; throw IOException("timeout") }
            fail("should throw")
        } catch (e: IOException) { assertEquals(1, sent) }
    }

    @Test fun aServerRefusalIsNotRetried() {
        var sent = 0
        try {
            TodayWidget.TapRetry.run("todo", "todo") { sent++; throw ApiException(404, "Not found") }
            fail("should throw")
        } catch (e: ApiException) { assertEquals(1, sent) }
    }
}
