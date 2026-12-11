package com.patrickreynolds.focustracker

/**
 * The Today widget's rows (D71): two blocks, the habits (as tiles, two to a row at every width, under category headings
 * that fold) and the to-dos (the to-dos and cards, one row each; the habits too when the widget's settings choose the
 * List look), in the order the widget's settings choose, with a divider between them.
 */
object TodayRows {
    sealed interface Row
    /** `count`: the habits in the group still to do, shown folded or open. */
    data class Heading(val groupId: String, val label: String, val count: Int, val folded: Boolean) : Row
    /** One row of habit tiles: [TILES_PER_ROW] side by side (one for the last of an odd group). */
    data class Tiles(val habits: List<Status.Item>) : Row
    /** A to-do or a card (or a habit, in the List look). */
    data class Entry(val item: Status.Item) : Row
    /** The line between the two blocks, named after the block below it. */
    data class Divider(val label: String) : Row

    /** Two at every width: at 2 cells wide too, with smaller tiles (widget_tiles_narrow.xml). */
    const val TILES_PER_ROW = 2
    const val HABITS = "Habits"
    const val TODOS = "To-dos"
    private const val HABIT = "habit"

    /**
     * The habits under their headings in the categories' order (none when there are no groups), a habit no group names
     * after them, then the to-dos and cards in the order the server sent; `todosFirst` puts the to-dos above the habits.
     */
    fun of(
        items: List<Status.Item>,
        groups: List<Status.HabitGroup>,
        folded: Set<String>,
        todosFirst: Boolean = false,
        habitTiles: Boolean = true,
        groupBy: String = WidgetConfig.GROUP_CATEGORY,
        perRow: Int = TILES_PER_ROW,
    ): List<Row> {
        val habits = items.filter { it.kind == HABIT }
        val todos = items.filter { it.kind != HABIT }.map(::Entry)
        val habitRows = habitBlock(habits, groupsFor(habits, groups, groupBy), folded, habitTiles, perRow)
        val blocks = if (todosFirst) listOf(TODOS to todos, HABITS to habitRows) else listOf(HABITS to habitRows, TODOS to todos)
        val shown = blocks.filter { it.second.isNotEmpty() }
        if (shown.size < 2) return shown.flatMap { it.second }
        return shown[0].second + Divider(shown[1].first) + shown[1].second
    }

    /** `habitTiles` false: the widget's List look (D71), each habit a one-line row like a to-do. */
    /** The habit groups to draw: the categories', Daily and Weekly, each category within each (Both), or none. */
    fun groupsFor(habits: List<Status.Item>, categories: List<Status.HabitGroup>, groupBy: String): List<Status.HabitGroup> {
        val freq = listOf(
            Status.HabitGroup("freq:day", "Daily", habits.filter { it.per != "week" }.map { it.id }),
            Status.HabitGroup("freq:week", "Weekly", habits.filter { it.per == "week" }.map { it.id }),
        ).filter { it.habitIds.isNotEmpty() }
        return when (groupBy) {
            WidgetConfig.GROUP_NONE -> emptyList()
            WidgetConfig.GROUP_FREQ -> freq
            WidgetConfig.GROUP_BOTH -> if (categories.isEmpty()) freq else freq.flatMap { f ->
                val inCategories = categories.map { c ->
                    Status.HabitGroup("${f.id}:${c.id}", "${f.label} · ${c.label}", f.habitIds.filter { it in c.habitIds })
                }
                val none = f.habitIds.filter { id -> categories.none { id in it.habitIds } }
                (inCategories + Status.HabitGroup("${f.id}:none", f.label, none)).filter { it.habitIds.isNotEmpty() }
            }
            else -> categories
        }
    }

    private fun habitBlock(habits: List<Status.Item>, groups: List<Status.HabitGroup>, folded: Set<String>, habitTiles: Boolean, perRow: Int): List<Row> {
        fun tiles(list: List<Status.Item>): List<Row> =
            if (habitTiles) list.chunked(perRow.coerceIn(1, 3)).map(::Tiles) else list.map(::Entry)
        if (groups.isEmpty()) return tiles(habits)
        val grouped = groups.flatMap { group ->
            val mine = habits.filter { it.id in group.habitIds }
            if (mine.isEmpty()) return@flatMap emptyList<Row>()
            val isFolded = group.id in folded
            listOf(Heading(group.id, group.label, mine.count { !it.done }, isFolded)) + if (isFolded) emptyList() else tiles(mine)
        }
        // A habit the groups do not name is still listed, after them.
        val unnamed = habits.filter { habit -> groups.none { habit.id in it.habitIds } }
        return grouped + tiles(unnamed)
    }

    fun headingText(h: Heading): String = "${if (h.folded) "▸" else "▾"} ${h.label}"

    fun headingCount(h: Heading): String = "${h.count} left"

    /** The small text with an item: a habit's progress ("0 of 3", "10 min"); none for a to-do or card (no "From <date>"). */
    fun detail(item: Status.Item): String? = item.detail?.takeIf { item.kind == HABIT && it.isNotEmpty() }

    /** A habit tile's name: a done habit is marked ✓ (and drawn dimmed). */
    fun tileName(item: Status.Item): String = if (item.done) "✓ ${item.title}" else item.title
}
