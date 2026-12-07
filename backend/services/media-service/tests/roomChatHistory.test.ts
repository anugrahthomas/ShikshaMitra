import { describe, expect, test } from "vitest";
import type { ChatMessage } from "../src/signaling/validation.ts";
import { Room } from "../src/mediasoup/room.ts";

// Room-method tests live apart from chatHistory.test.ts on purpose:
// importing Room pulls in config.ts, which throws unless JWT_SECRET
// is set (it is, via .env, when the service runs). The pure-helper
// tests stay loadable without it.

function message(id: string, socketId = "s1", name = "Ana"): ChatMessage {
  return { id, socketId, name, text: "hello " + id, at: 1000 };
}

function fileMessage(id: string): ChatMessage {
  return {
    id,
    socketId: "s1",
    name: "Ana",
    text: "",
    at: 1000,
    file: {
      id: "file-1",
      name: "notes.pdf",
      size: 123,
      mime: "application/pdf",
      url: "/api/media/chat-files/file-1",
    },
  };
}

/**
 * A Room without a mediasoup Router: Room.create needs a worker, and
 * the history methods touch no media state, so the tests below build
 * a bare instance and seed the history field directly.
 */
function bareRoom(): Room {
  const room = Object.create(Room.prototype) as Room;
  (room as unknown as { chatHistory: ChatMessage[] }).chatHistory = [];
  return room;
}

describe("Room chat history", () => {
  test("getChatHistory returns messages oldest first", () => {
    const room = bareRoom();
    room.addChatMessage(message("m0"));
    room.addChatMessage(message("m1"));
    expect(room.getChatHistory().map((m) => m.id)).toEqual(["m0", "m1"]);
  });

  test("getChatHistory returns a copy: mutating it leaves the room alone", () => {
    const room = bareRoom();
    room.addChatMessage(message("m0"));
    const copy = room.getChatHistory();
    copy.push(message("m1"));
    expect(room.getChatHistory().length).toBe(1);
    expect(room.getChatHistory().map((m) => m.id)).toEqual(["m0"]);
  });

  test("addChatMessage caps at 50, dropping the oldest", () => {
    const room = bareRoom();
    for (let i = 0; i < 55; i++) {
      room.addChatMessage(message("m" + i));
    }
    const history = room.getChatHistory();
    expect(history.length).toBe(50);
    expect(history.at(0)?.id).toBe("m5");
    expect(history.at(-1)?.id).toBe("m54");
  });

  test("removeChatMessage returns true and drops the message, false for unknown ids", () => {
    const room = bareRoom();
    room.addChatMessage(message("m0"));
    room.addChatMessage(message("m1"));
    expect(room.removeChatMessage("m0")).toBe(true);
    expect(room.getChatHistory().map((m) => m.id)).toEqual(["m1"]);
    expect(room.removeChatMessage("m0")).toBe(false);
    expect(room.removeChatMessage("nope")).toBe(false);
  });

  test("a file message round-trips through the history with its attachment", () => {
    const room = bareRoom();
    room.addChatMessage(fileMessage("m0"));
    const stored = room.getChatHistory();
    expect(stored.length).toBe(1);
    expect(stored[0]?.file?.id).toBe("file-1");
    expect(stored[0]?.file?.name).toBe("notes.pdf");
  });
});
