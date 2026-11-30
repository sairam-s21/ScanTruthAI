package com.scantruth.ai.domain

import com.scantruth.ai.ai.AiResponseParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class TypedIngredientRulesTest {

    @Test
    fun realIngredientsPassTheLocalCheck() {
        listOf(
            "Sugar", "palm oil", "INS 322", "E330", "INS 500(ii)", "Whey powder",
            "Bacillus coagulans", "magnesium stearate", "sugr"
        ).forEach { assertNull(it, TypedIngredientRules.localProblem(it)) }
    }

    @Test
    fun obviousJunkIsRejectedLocally() {
        listOf("123", "asdfgh", "qwerty", "aaaaaa", "xzqkt", "!!", "a".repeat(10) + " b".repeat(30))
            .forEach { assertNotNull(it, TypedIngredientRules.localProblem(it)) }
    }

    @Test
    fun splitTrimsAndDropsDuplicates() {
        assertEquals(listOf("sugar", "salt"), TypedIngredientRules.split(" sugar, salt ,,sugar\n"))
    }

    @Test
    fun messageListsRejectedAndUnverifiedEntries() {
        assertNull(TypedIngredientRules.message(TypedIngredientCheck(listOf("Sugar"), emptyList())))
        val message = TypedIngredientRules.message(
            TypedIngredientCheck(listOf("Salt"), listOf("blah" to "not a recognizable ingredient"), listOf("Salt"))
        )!!
        assert(message.contains("\"blah\" (not a recognizable ingredient)"))
        assert(message.contains("without an AI check"))
    }

    @Test
    fun parserNeedsOneResultPerEntry() {
        val raw = """```json
            {"results": [
              {"isValid": true, "normalizedName": "  Sugar ", "reason": ""},
              {"isValid": false, "normalizedName": "", "reason": "not a recognizable ingredient"}
            ]}
            ```"""
        val results = AiResponseParser.parseTypedIngredientResults(raw, 2)!!
        assertEquals("Sugar", results[0].normalizedName)
        assertEquals(false, results[1].isValid)
        assertEquals("not a recognizable ingredient", results[1].reason)

        assertNull(AiResponseParser.parseTypedIngredientResults(raw, 3))
        assertNull(AiResponseParser.parseTypedIngredientResults("""{"results":[{"normalizedName":"x"}]}""", 1))
        assertNull(AiResponseParser.parseTypedIngredientResults("not json", 1))
    }
}
