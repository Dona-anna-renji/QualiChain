const express = require("express");
const router = express.Router();
const pool = require("../db");

/* ---------------- HELPER: BADGE LOGIC ---------------- */

function getBadgeLevel(upvotes) {
  if (upvotes >= 1000) return "PLATINUM";
  if (upvotes >= 500) return "GOLD";
  if (upvotes >= 200) return "SILVER";
  if (upvotes >= 10) return "BRONZE";
  return null;
}

const badgeOrder = ["BRONZE", "SILVER", "GOLD", "PLATINUM"];

/* ---------------- GET: FETCH UPVOTES ---------------- */

router.get("/:id/upvotes", async (req, res) => {
  try {
    const userId = req.params.id;

    const [rows] = await pool.query(
      "SELECT post_id FROM post_upvotes WHERE user_id = ?",
      [userId]
    );

    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Fetch upvotes failed" });
  }
});

/* ---------------- POST: ADD UPVOTE + BADGE ---------------- */

router.post("/:id/upvote", async (req, res) => {
  try {
    const userId = req.params.id;
    const { postId } = req.body;

    // 1️⃣ Insert upvote
    await pool.query(
      "INSERT INTO post_upvotes (user_id, post_id) VALUES (?, ?)",
      [userId, postId]
    );

    // 2️⃣ Count total upvotes
    const [[{ totalUpvotes }]] = await pool.query(
      "SELECT COUNT(*) AS totalUpvotes FROM post_upvotes WHERE user_id = ?",
      [userId]
    );

    // 3️⃣ Fetch current badge
    const [[user]] = await pool.query(
      "SELECT badge_level FROM users WHERE id = ?",
      [userId]
    );

    const newBadge = getBadgeLevel(totalUpvotes);
    let badgeUpdated = false;

    // 4️⃣ Upgrade badge if threshold crossed
    if (
      newBadge &&
      (!user.badge_level ||
        badgeOrder.indexOf(newBadge) > badgeOrder.indexOf(user.badge_level))
    ) {
      await pool.query(
        "UPDATE users SET badge_level = ? WHERE id = ?",
        [newBadge, userId]
      );
      badgeUpdated = true;
    }

    res.json({
      success: true,
      totalUpvotes,
      badge: newBadge,
      badgeUpdated
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Upvote failed" });
  }
});

module.exports = router;
