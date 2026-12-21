import express from "express";
import http from "node:http";
import { Server } from "socket.io";
import { TikTokLiveConnection, WebcastEvent, ControlEvent } from "tiktok-live-connector";

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.get("/", (_req, res) => res.sendFile(new URL("./index.html", import.meta.url).pathname));

let liveConnection = null;
let connectedUsername = null;

io.on("connection", (socket) => {
  socket.emit("status", { connected: Boolean(liveConnection), username: connectedUsername });

  socket.on("connect-live", async ({ username }) => {
    const clean = String(username || "").trim().replace(/^@/, "");
    if (!/^[a-zA-Z0-9._]{2,24}$/.test(clean)) {
      socket.emit("notice", "กรุณาตรวจสอบชื่อบัญชี TikTok");
      return;
    }

    try {
      if (liveConnection) {
        await liveConnection.disconnect().catch(() => {});
        liveConnection = null;
        connectedUsername = null;
      }

      const conn = new TikTokLiveConnection(clean);
      liveConnection = conn;
      connectedUsername = clean;

      conn.on(WebcastEvent.CHAT, (event) => {
        io.emit("chat-event", {
          user: event.user?.displayId || "ผู้ชม",
          text: event.content || ""
        });
      });

      conn.on(WebcastEvent.GIFT, (event) => {
        // Ignore unfinished streak updates to avoid counting the same gift repeatedly.
        if (event.gift?.type === 1 && event.repeatEnd !== 1) return;
        io.emit("gift-event", {
          user: event.user?.displayId || "ผู้ชม",
          gift: event.gift?.name || `ของขวัญ ${event.giftId ?? ""}`,
          count: event.repeatCount || 1
        });
      });

      conn.on(ControlEvent.ERROR, ({ info }) => {
        io.emit("notice", `การเชื่อมต่อแจ้งข้อผิดพลาด: ${info || "ไม่ทราบสาเหตุ"}`);
      });

      await conn.connect();
      io.emit("status", { connected: true, username: clean });
      io.emit("notice", `เชื่อมต่อห้อง LIVE ของ @${clean} แล้ว`);
    } catch (err) {
      liveConnection = null;
      connectedUsername = null;
      io.emit("status", { connected: false, username: null });
      io.emit("notice", `เชื่อมต่อไม่สำเร็จ: ${err?.message || "ตรวจสอบว่าบัญชีกำลัง LIVE และลองใหม่"}`);
    }
  });

  socket.on("disconnect-live", async () => {
    if (liveConnection) await liveConnection.disconnect().catch(() => {});
    liveConnection = null;
    connectedUsername = null;
    io.emit("status", { connected: false, username: null });
    io.emit("notice", "ตัดการเชื่อมต่อแล้ว");
  });
});

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`AI สั่งได้ LIVE เปิดที่พอร์ต ${port}`));
