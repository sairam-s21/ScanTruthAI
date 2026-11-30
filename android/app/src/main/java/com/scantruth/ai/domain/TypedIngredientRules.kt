package com.scantruth.ai.domain

/** Outcome of checking hand-typed ingredient entries before they join the scan list. */
data class TypedIngredientCheck(
    val accepted: List<String>,
    /** Entry as typed, paired with the reason it was not added. */
    val rejected: List<Pair<String, String>>,
    /** Entries added without an AI check because no model could be reached. */
    val unverified: List<String> = emptyList()
)

/**
 * Rules for typed ingredient entries, shared by the on-device and cloud checks. Same rules as
 * the website: obvious junk is rejected here without a model call; everything else goes to
 * Gemini Nano (or Gemini 3.5 Flash-Lite when Nano is unavailable).
 */
object TypedIngredientRules {

    private val additiveCode = Regex("""^(?:ins|e)\s?-?\d{3,4}[a-z]?(?:\s?\([ivx]+\))?$""", RegexOption.IGNORE_CASE)
    private val twoLetters = Regex("""\p{L}{2,}""")
    private val repeatedChar = Regex("""(.)\1{3,}""")
    private val keyboardRuns = listOf(
        "asdf", "qwer", "zxcv", "hjkl", "uiop", "sdfg", "dfgh", "fghj", "ghjk", "wert",
        "erty", "rtyu", "tyui", "xcvb", "cvbn", "vbnm"
    )
    private val word = Regex("""\p{L}+""")
    private const val NOT_REAL = "it doesn't look like a real ingredient name"

    /** Splits typed text on commas and new lines, trimmed, without duplicates. */
    fun split(raw: String): List<String> =
        raw.split(',', '\n').map { it.trim() }.filter { it.isNotEmpty() }.distinct()

    /** Why [text] is clearly not an ingredient name, or null if it might be one. */
    fun localProblem(text: String): String? {
        val t = text.trim()
        if (additiveCode.matches(t)) return null
        if (!twoLetters.containsMatchIn(t)) return "it has no letters, so it isn't an ingredient name"
        if (t.length > 60) return "it's too long for one ingredient; separate ingredients with commas"
        val lower = t.lowercase()
        if (repeatedChar.containsMatchIn(lower)) return NOT_REAL
        if (keyboardRuns.any { it in lower }) return NOT_REAL
        val noVowelWord = word.findAll(lower).any { m ->
            m.value.length >= 5 && m.value.none { it in "aeiouy" }
        }
        if (noVowelWord) return NOT_REAL
        return null
    }

    fun prompt(items: List<String>): String = buildString {
        appendLine(
            "A user typed the entries below into the ingredient list of a food, beverage, " +
                "supplement or medicine they want analysed."
        )
        appendLine(
            "For each entry decide whether it is a real ingredient that could appear on such a " +
                "label. Valid examples: foods and food components (sugar, whey powder, rolled oats), " +
                "additives and their codes (soy lecithin, INS 322, E330), vitamins and minerals, " +
                "probiotic strains, and active or inactive medicine ingredients (paracetamol, " +
                "magnesium stearate). Misspellings of real ingredients are fine; correct them."
        )
        appendLine(
            "Reject gibberish, random words, sentences, whole product or brand names (for example " +
                "\"Coca-Cola\" or \"Maggi noodles\"), and anything that is not an ingredient."
        )
        appendLine()
        appendLine(
            "Return ONLY valid JSON: {\"results\": [{\"isValid\": boolean, \"normalizedName\": " +
                "string, \"reason\": string}, ...]}"
        )
        appendLine("with exactly one result per entry, in the same order.")
        appendLine(
            "\"normalizedName\": the correctly spelled ingredient name in sentence case, keeping " +
                "codes as written (e.g. \"INS 322\"). Empty if invalid."
        )
        appendLine(
            "\"reason\": a short reason when invalid, written to the user (e.g. \"not a " +
                "recognizable ingredient\"). Empty if valid."
        )
        appendLine()
        appendLine("Entries:")
        items.forEachIndexed { i, item ->
            appendLine("${i + 1}. \"${item.replace("\\", "\\\\").replace("\"", "\\\"")}\"")
        }
    }

    /** User-facing note for the Scan screen, or null when everything was added. */
    fun message(check: TypedIngredientCheck): String? {
        val notes = mutableListOf<String>()
        if (check.rejected.isNotEmpty()) {
            notes += "Not added: " +
                check.rejected.joinToString(", ") { (text, reason) -> "\"$text\" ($reason)" } +
                ". Check the spelling and try again."
        }
        if (check.unverified.isNotEmpty()) {
            notes += "Added without an AI check because no AI model is reachable right now. " +
                "Check the names yourself."
        }
        return notes.takeIf { it.isNotEmpty() }?.joinToString(" ")
    }
}
