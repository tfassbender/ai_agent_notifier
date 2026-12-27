package com.tfassbender.aiagentnotifier

/** The user's switches. They are applied on the watch, so they also work offline. */
data class Switches(val all: Boolean = true, val done: Boolean = true, val question: Boolean = true) {
    fun allow(event: String?): Boolean = all && when (event) {
        "done" -> done
        "question" -> question
        else -> false // from a newer relay; this version does not know what it means
    }
}

/** What a notification shows. The PC leaves out whatever the user does not want to send. */
data class Alert(val title: String, val text: String, val agent: String?) {
    companion object {
        fun from(data: Map<String, String>): Alert {
            fun field(name: String) = data[name]?.trim()?.ifEmpty { null }
            val event = if (data["event"] == "question") "Question" else "Done"
            return Alert(
                title = listOfNotNull(event, field("project")).joinToString(" · "),
                text = listOfNotNull(field("message"), field("answer")).joinToString("\n"),
                agent = field("agent"),
            )
        }
    }
}
