package com.patrickreynolds.focustracker

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class HabitOrderTest {
    private val usage = JSONObject("""{"coding":{"projects":8,"habits":1},"job":{"projects":1},"music":{"habits":2},"daily":{"habits":3}}""")
    private fun parse(vararg places: String) = HabitOrder.parse(
        JSONArray(listOf("coding", "job", "music", "daily").mapIndexed { n, id -> """{"id":"$id","label":"${id.uppercase()}","habit_ord":${places.getOrElse(n) { "null" }}}""" }.toString()
            .let { "[" + it.removePrefix("[").removeSuffix("]") + "]" }),
        usage,
    )
    private fun shown(o: HabitOrder) = o.shown.map { it.id }

    @Test fun listsTheCategoriesHabitsUseInTheirOrder() {
        assertEquals(listOf("coding", "music", "daily"), shown(parse()))
        assertEquals("DAILY", parse().shown.last().label)
        assertEquals(listOf("daily", "coding", "music"), shown(parse("2", "3", "4", "1")))
        // One with no place comes after those that have one.
        assertEquals(listOf("music", "coding", "daily"), shown(parse("null", "null", "1", "null")))
    }

    @Test fun movesPastTheNextOneShown() {
        val up = parse().move("daily", -1)
        assertEquals(listOf("coding", "daily", "music"), shown(up))
        val top = up.move("daily", -1)
        assertEquals(listOf("daily", "coding", "job", "music"), top.ids) // the category with no habits keeps its place
        assertEquals(listOf("job", "music", "coding", "daily"), parse().move("coding", 1).ids)
        assertEquals("""{"ids":["daily","coding","job","music"]}""", top.body().toString())
    }

    @Test fun staysAtAnEnd() {
        assertEquals(parse(), parse().move("coding", -1))
        assertEquals(parse(), parse().move("daily", 1))
        assertEquals(parse(), parse().move("job", 1)) // not listed
    }

    @Test fun anOlderServerSendsNoPlaces() {
        val old = HabitOrder.parse(JSONArray("""[{"id":"b","label":"B"},{"id":"a","label":"A"}]"""), JSONObject("""{"a":{"habits":1},"b":{"habits":1}}"""))
        assertEquals(listOf("b", "a"), old.ids)
    }
}
