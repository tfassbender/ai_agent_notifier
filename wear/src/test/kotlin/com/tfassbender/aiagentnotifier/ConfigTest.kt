package com.tfassbender.aiagentnotifier

import java.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class ConfigTest {
    private val config = Config("https://relay.example.com", "project", "1:2:android:3", "key", "2")

    private fun encode(text: String) = Base64.getUrlEncoder().withoutPadding().encodeToString(text.toByteArray())

    @Test
    fun `reads what the script sends`() {
        assertEquals(config, Config.decode(encode(config.toJson())))
        assertEquals(config, Config.decode(encode(config.copy(relay = "https://relay.example.com/").toJson())))
        assertEquals("relay.example.com", config.relayHost)
    }

    @Test
    fun `needs encryption, except for tests`() {
        val http = encode(config.copy(relay = "http://10.0.2.2:8787").toJson())
        assertNull(Config.decode(http))
        assertNotNull(Config.decode(http, allowHttp = true))
    }

    @Test
    fun `rejects unusable input`() {
        assertNull(Config.decode("not base64!"))
        assertNull(Config.decode(encode("no json")))
        assertNull(Config.decode(encode("""{"relay":"https://relay.example.com"}""")))
        assertNull(Config.decode(encode(config.copy(relay = "https://").toJson())))
        assertNull(Config.decode(encode(config.copy(relay = "file:///data").toJson())))
    }
}
