import { randomUUID } from "node:crypto";
import { basename } from "node:path";
import { text } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";

const QUESTION_TOOLS = {
  AskUserQuestion: "Claude has a question for you",
  ExitPlanMode: "Claude wants you to review its plan",
};

/**
 * Handles one hook call of Claude Code. Each call is its own process, so they share small files (`state`):
 * - "done": Claude has finished, and the process that wrote it is waiting to send
 * - "question": a question or plan is open. Claude Code reports it with the same text as a permission.
 *
 * Claude Code's own "idle_prompt" is not used, because it did not arrive reliably.
 */
export async function handleClaudeHook({ files, send, stdin = process.stdin }) {
  const input = JSON.parse(await text(stdin));
  const state = files.sessionState(input.session_id);
  const fields = (message, answer) => ({
    agent: "Claude Code",
    // The start folder of the session; cwd changes when Claude changes the folder.
    project: basename(process.env.CLAUDE_PROJECT_DIR || input.cwd || ""),
    message,
    answer,
  });

  switch (input.hook_event_name) {
    case "Stop": {
      state.remove("question");
      const id = randomUUID();
      state.write("done", id);
      await sleep((await files.doneDelaySeconds()) * 1000);
      // Removed or replaced: the user has answered, or Claude has finished again in the meantime.
      if (state.read("done") !== id) return;
      state.remove("done");
      await send("done", fields("Claude is waiting for your input", input.last_assistant_message));
      return;
    }
    case "UserPromptSubmit":
    case "SessionEnd":
      state.remove("done");
      state.remove("question");
      return;
    case "PreToolUse":
      if (!QUESTION_TOOLS[input.tool_name]) return;
      state.remove("done");
      state.write(
        "question",
        JSON.stringify({ message: QUESTION_TOOLS[input.tool_name], text: input.tool_input?.questions?.[0]?.question }),
      );
      return;
    case "PostToolUse":
      if (QUESTION_TOOLS[input.tool_name]) state.remove("question");
      return;
    case "Notification": {
      if (!["permission_prompt", "elicitation_dialog"].includes(input.notification_type)) return;
      state.remove("done");
      const question = JSON.parse(state.read("question") ?? "null");
      await send("question", fields(question?.message ?? input.message, question?.text));
      return;
    }
  }
}
