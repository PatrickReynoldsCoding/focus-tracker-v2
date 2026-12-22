package com.patrickreynolds.focustracker

import org.json.JSONArray
import org.json.JSONObject

/**
 * The order of the habit groups (D98), changed in the Today widget's settings. The server keeps one order for each
 * profile (`habit_ord` of a category), so the app's panels and every widget show the same one. Same rules as
 * src/core/habit-groups.ts: a category without a place comes after those with one, in the categories' own order.
 */
data class HabitOrder(val categories: List<Category>) {
    /** `used`: some habit has it, so it is listed in the settings; the others keep their place unseen. */
    data class Category(val id: String, val label: String, val used: Boolean)

    val shown: List<Category> get() = categories.filter { it.used }
    val ids: List<String> get() = categories.map { it.id }

    /** One place up (-1) or down (1) among those shown; the same order at an end. */
    fun move(id: String, by: Int): HabitOrder {
        val at = shown.indexOfFirst { it.id == id }
        val next = shown.getOrNull(at + by)
        if (at < 0 || next == null) return this
        val moved = shown[at]
        val rest = categories - moved
        val to = rest.indexOf(next) + if (by > 0) 1 else 0
        return HabitOrder(rest.take(to) + moved + rest.drop(to))
    }

    fun body(): JSONObject = JSONObject().put("ids", JSONArray(ids))

    companion object {
        const val PATH = "/api/categories/habit-order"

        /** From GET /api/categories (in the categories' own order) and GET /api/categories/usage. */
        fun parse(categories: JSONArray, usage: JSONObject): HabitOrder {
            val rows = (0 until categories.length()).map { categories.getJSONObject(it) }.sortedBy { it.optDouble("habit_ord", Double.MAX_VALUE).let { d -> if (d.isNaN()) Double.MAX_VALUE else d } }
            return HabitOrder(rows.map {
                val id = it.getString("id")
                Category(id, it.optString("label", id), (usage.optJSONObject(id)?.optInt("habits") ?: 0) > 0)
            })
        }
    }
}
