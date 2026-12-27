package com.tfassbender.aiagentnotifier

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AlertTest {
    @Test
    fun `everything is on by default`() {
        assertTrue(Switches().allow("done"))
        assertTrue(Switches().allow("question"))
    }

    @Test
    fun `each event has its own switch`() {
        assertFalse(Switches(done = false).allow("done"))
        assertTrue(Switches(done = false).allow("question"))
        assertFalse(Switches(question = false).allow("question"))
        assertTrue(Switches(question = false).allow("done"))
    }

    @Test
    fun `the main switch turns off everything`() {
        assertFalse(Switches(all = false).allow("done"))
        assertFalse(Switches(all = false).allow("question"))
    }

    @Test
    fun `unknown and missing events are not shown`() {
        assertFalse(Switches().allow("other"))
        assertFalse(Switches().allow(null))
    }

    @Test
    fun `shows all fields`() {
        val data = mapOf(
            "event" to "question", "agent" to "Claude Code", "project" to "demo",
            "message" to "needs your permission", "answer" to "I would like to",
        )
        assertEquals(Alert("Question · demo", "needs your permission\nI would like to", "Claude Code"), Alert.from(data))
    }

    @Test
    fun `leaves out missing and empty fields`() {
        assertEquals(Alert("Done", "", null), Alert.from(mapOf("event" to "done", "project" to " ")))
    }

    @Test
    fun `a code is valid until it expires`() {
        assertTrue(PairingCode("ABCDEFGH", 1000).isValid(now = 999))
        assertFalse(PairingCode("ABCDEFGH", 1000).isValid(now = 1000))
    }
}
