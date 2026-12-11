package com.patrickreynolds.focustracker

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Today widget's rows (D70, D71): habit tiles under category headings, a divider, then the to-dos (or the other way round); no top bar, so no session line. */
class TodayRowsTest {
    private val status = """{"mode":"personal","day":"2026-11-27","todos_due":[],"habits_left":[],"notifications":[],
      "today_list":{"left":3,"done":0,"items":[
        {"kind":"habit","id":"run","title":"Run"},{"kind":"habit","id":"stretch","title":"Stretch"},{"kind":"todo","id":"t1","title":"Post parcel"}]},
      "habit_groups":[{"id":"health","label":"Health","habit_ids":["stretch"]},{"id":"none","label":"No category","habit_ids":["run"]}]}"""

    // The owner's case for Option B: 8 habits in 3 categories and 2 to-dos.
    private val eight = """{"mode":"personal","day":"2026-11-29","todos_due":[],"habits_left":[],"notifications":[],
      "today_list":{"left":10,"done":0,"items":[
        {"kind":"todo","id":"t1","title":"Post parcel"},
        {"kind":"habit","id":"h1","title":"Run","progress":"0 of 3"},{"kind":"habit","id":"h2","title":"Stretch"},
        {"kind":"habit","id":"h3","title":"Piano","progress":"10 min"},{"kind":"habit","id":"h4","title":"Read"},
        {"kind":"habit","id":"h5","title":"Spanish"},{"kind":"habit","id":"h6","title":"Journal"},
        {"kind":"habit","id":"h7","title":"Tidy"},{"kind":"habit","id":"h8","title":"Water plants"},
        {"kind":"card","id":"c1","title":"Paint door","late":"2026-11-20"}]},
      "habit_groups":[{"id":"health","label":"Health","habit_ids":["h1","h2","h3"]},{"id":"mind","label":"Mind","habit_ids":["h4","h5","h6"]},
        {"id":"home","label":"Home","habit_ids":["h7","h8"]}]}"""

    private fun show(r: TodayRows.Row): String = when (r) {
        is TodayRows.Heading -> "${TodayRows.headingText(r)} (${TodayRows.headingCount(r)})"
        is TodayRows.Tiles -> r.habits.joinToString(" | ") { it.title }
        is TodayRows.Entry -> "${if (r.item.kind == "habit") "+" else "☐"} ${r.item.title}"
        is TodayRows.Divider -> "— ${r.label}"
    }

    private fun rows(json: String = status, folded: Set<String> = emptySet(), todosFirst: Boolean = false, habitTiles: Boolean = true, groupBy: String = WidgetConfig.GROUP_CATEGORY, perRow: Int = 2): List<String> {
        val s = Status.parse(JSONObject(json))
        return TodayRows.of(s.items, s.habitGroups, folded, todosFirst, habitTiles, groupBy, perRow).map(::show)
    }

    @Test fun putsHabitsUnderTheirCategoryInTheCategoriesOrder() {
        assertEquals(listOf("▾ Health (1 left)", "Stretch", "▾ No category (1 left)", "Run", "— To-dos", "☐ Post parcel"), rows())
    }

    @Test fun aFoldedGroupKeepsItsHeadingAndCount() {
        assertEquals(listOf("▸ Health (1 left)", "▾ No category (1 left)", "Run", "— To-dos", "☐ Post parcel"), rows(folded = setOf("health")))
    }

    @Test fun pairsTheHabitsOfEachGroupIntoTileRows() {
        assertEquals(
            listOf(
                "▾ Health (3 left)", "Run | Stretch", "Piano",
                "▾ Mind (3 left)", "Read | Spanish", "Journal",
                "▾ Home (2 left)", "Tidy | Water plants",
                "— To-dos", "☐ Post parcel", "☐ Paint door",
            ),
            rows(eight),
        )
        // 8 habits, 3 headings, the divider and 2 to-dos in 11 rows (was 16, each taller, with the session row above).
        assertEquals(11, rows(eight).size)
    }

    @Test fun everyTileSizeHasThreeSlotsAndOneLineNames() {
        assertEquals(2, TodayRows.TILES_PER_ROW)
        assertEquals(listOf("▾ Health (3 left)", "Run | Stretch", "Piano", "▾ Mind (3 left)"), rows(eight).take(4))
        val res = listOf(java.io.File("src/main/res"), java.io.File("app/src/main/res")).first { it.isDirectory }
        for (name in listOf("widget_tiles", "widget_tiles_compact", "widget_tiles_full")) {
            val layout = java.io.File(res, "layout/$name.xml").readText()
            assertTrue("$name: a tile's name is one line", Regex("id/name1\"[^>]*maxLines=\"1\"[^>]*ellipsize=\"end\"").containsMatchIn(layout))
        }
    }

    @Test fun tilesPerRowFollowsTheSetting() {
        assertEquals(listOf("▾ Health (3 left)", "Run | Stretch | Piano"), rows(eight, perRow = 3).take(2))
        assertEquals(listOf("▾ Health (3 left)", "Run", "Stretch", "Piano"), rows(eight, perRow = 1).take(4))
    }

    @Test fun habitsCanGroupByHowOftenTheyRepeat() {
        val json = """{"day":"2026-12-11","today_list":{"items":[
            {"kind":"habit","id":"a","title":"Vitamins","per":"day"},{"kind":"habit","id":"b","title":"Rust","per":"week"},
            {"kind":"habit","id":"c","title":"Violin","per":"day"}]},
            "habit_groups":[{"id":"health","label":"Health","habit_ids":["a"]},{"id":"learn","label":"Learning","habit_ids":["b","c"]}]}"""
        assertEquals(listOf("▾ Daily (2 left)", "Vitamins | Violin", "▾ Weekly (1 left)", "Rust"), rows(json, groupBy = WidgetConfig.GROUP_FREQ))
        assertEquals(
            listOf("▾ Daily · Health (1 left)", "Vitamins", "▾ Daily · Learning (1 left)", "Violin", "▾ Weekly · Learning (1 left)", "Rust"),
            rows(json, groupBy = WidgetConfig.GROUP_BOTH),
        )
        assertEquals(listOf("Vitamins | Rust", "Violin"), rows(json, groupBy = WidgetConfig.GROUP_NONE))
        assertEquals(listOf("▾ Health (1 left)", "Vitamins", "▾ Learning (2 left)", "Rust | Violin"), rows(json))
    }

    @Test fun toDosAndCardsShowNoDetailHabitsKeepTheirs() {
        val s = Status.parse(JSONObject(eight))
        val card = s.items.first { it.id == "c1" }
        assertEquals("From 2026-11-20", card.detail) // the status still carries it
        assertNull(TodayRows.detail(card))
        assertNull(TodayRows.detail(Status.Item("t9", "Post parcel", "From 2026-11-01", "todo")))
        assertEquals("0 of 3", TodayRows.detail(s.items.first { it.id == "h1" }))
        assertEquals("10 min", TodayRows.detail(s.items.first { it.id == "h3" }))
        assertNull(TodayRows.detail(s.items.first { it.id == "h2" }))
    }

    @Test fun theToDosCanGoAboveTheHabits() {
        assertEquals(
            listOf("☐ Post parcel", "☐ Paint door", "— Habits", "▾ Health (3 left)", "Run | Stretch"),
            rows(eight, todosFirst = true).take(5),
        )
    }

    @Test fun noDividerWhenOneBlockIsEmpty() {
        val s = Status.parse(JSONObject(eight))
        val habits = s.items.filter { it.kind == "habit" }
        for (first in listOf(false, true)) {
            assertTrue(TodayRows.of(habits, s.habitGroups, emptySet(), todosFirst = first).none { it is TodayRows.Divider })
        }
        val todosOnly = TodayRows.of(s.items.filter { it.kind != "habit" }, s.habitGroups, emptySet())
        assertEquals(listOf("☐ Post parcel", "☐ Paint door"), todosOnly.map(::show))
    }

    @Test fun withNoGroupsTheHabitsAreTilesWithoutHeadings() {
        val s = Status.parse(JSONObject(status))
        assertEquals(listOf("Run | Stretch", "— To-dos", "☐ Post parcel"), TodayRows.of(s.items, emptyList(), setOf("health")).map(::show))
    }

    @Test fun aHabitNoGroupNamesIsStillListed() {
        val s = Status.parse(JSONObject(status))
        val onlyHealth = TodayRows.of(s.items, s.habitGroups.take(1), setOf("health"))
        assertEquals(listOf("▸ Health (1 left)", "Run", "— To-dos", "☐ Post parcel"), onlyHealth.map(::show))
    }

    @Test fun aDoneHabitIsMarkedAndNotCountedAsLeft() {
        val done = status.replace("""{"kind":"habit","id":"stretch","title":"Stretch"}""", """{"kind":"habit","id":"stretch","title":"Stretch","state":"done"}""")
        val s = Status.parse(JSONObject(done))
        val stretch = s.items.first { it.id == "stretch" }
        assertTrue(stretch.done)
        assertFalse(s.items.first { it.id == "run" }.done)
        assertEquals("✓ Stretch", TodayRows.tileName(stretch))
        assertEquals("Run", TodayRows.tileName(s.items.first { it.id == "run" }))
        assertEquals("▾ Health (0 left)", rows(done).first())
    }

    @Test fun theListLookGivesEachHabitItsOwnRowUnderTheSameHeadings() {
        assertEquals(
            listOf("▾ Health (3 left)", "+ Run", "+ Stretch", "+ Piano", "▾ Mind (3 left)"),
            rows(eight, habitTiles = false).take(5),
        )
        assertEquals(14, rows(eight, habitTiles = false).size)
        assertEquals(listOf("▸ Health (1 left)", "▾ No category (1 left)", "+ Run", "— To-dos", "☐ Post parcel"), rows(folded = setOf("health"), habitTiles = false))
    }

    @Test fun theHabitLookIsAWidgetSettingThatDefaultsToTiles() {
        assertFalse(WidgetConfig(mode = "work").habitList)
        assertFalse(WidgetConfig.parse(JSONObject("""{"mode":"work","todosFirst":true}""")).habitList)
        val list = WidgetConfig(mode = "work", habitList = true)
        assertEquals(list, WidgetConfig.parse(list.toJson()))
    }

    @Test fun theToDoOrderIsAWidgetSettingThatDefaultsToBelow() {
        assertFalse(WidgetConfig(mode = "work").todosFirst)
        assertFalse(WidgetConfig.parse(JSONObject("""{"mode":"work"}""")).todosFirst) // widgets set up before D71
        val above = WidgetConfig(mode = "work", todosFirst = true)
        assertEquals(above, WidgetConfig.parse(above.toJson()))
    }
}
