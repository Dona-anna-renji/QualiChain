const express = require("express");
const router = express.Router();
const pool = require("../db");
const { distributor } = require("../contracts");
const { ethers } = require("ethers");

/* ---------------------------------------------------------
   QUALITY SCORING (ML-like)
--------------------------------------------------------- */

function randomForestQuality(lengthNorm, upvoteNorm, uniqueNorm) {
  const t1 = lengthNorm > 0.5 && upvoteNorm > 0.25 ? 1 : 0;
  const t2 = upvoteNorm > 0.5 || uniqueNorm > 0.6 ? 1 : 0;
  const t3 =
    lengthNorm > 0.8 ||
    (lengthNorm > 0.4 && upvoteNorm > 0.3 && uniqueNorm > 0.4)
      ? 1
      : 0;

  return (t1 + t2 + t3) / 3;
}

function computeQualityScore(body, upvotes, downvotes = 0) {
  const text = (body || "").trim();
  if (!text) return 0;

  const words = text.split(/\s+/).filter(Boolean);
  const total = words.length || 1;
  const unique = new Set(words.map(w => w.toLowerCase())).size;

  const lengthNorm = Math.min(1, total / 200);
  const upvotesNorm = Math.min(1, upvotes / 8);
  const downvotesNorm = Math.min(1, downvotes / 5);
  const uniqueNorm = unique / total;

  const W_LENGTH = 0.4;
  const W_UPVOTES = 0.35;
  const W_UNIQUE = 0.2;
  const W_DOWNVOTES = 0.25;

  const baseScore =
    100 *
    (W_LENGTH * lengthNorm +
      W_UPVOTES * upvotesNorm +
      W_UNIQUE * uniqueNorm -
      W_DOWNVOTES * downvotesNorm);

  const rfProb = randomForestQuality(lengthNorm, upvotesNorm, uniqueNorm);
  const multiplier = 0.5 + 0.5 * rfProb;

  return Math.max(0, Number((baseScore * multiplier).toFixed(2)));
}

/* ---------------------------------------------------------
   GET ALL POSTS
--------------------------------------------------------- */

router.get("/", async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT p.*, u.username
       FROM posts p
       JOIN users u ON p.user_id = u.id
       ORDER BY p.created_at DESC`
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------------------------------------------------------
   CREATE POST
--------------------------------------------------------- */

router.post("/", async (req, res) => {
  try {
    const { user_id, title, body } = req.body;
    if (!user_id || !body) {
      return res.status(400).json({ error: "Missing user_id or body" });
    }

    const [result] = await pool.query(
      "INSERT INTO posts (user_id, title, body) VALUES (?,?,?)",
      [user_id, title || null, body]
    );

    const score = computeQualityScore(body, 0, 0);

    await pool.query(
      "UPDATE posts SET quality_score = ? WHERE id = ?",
      [score, result.insertId]
    );

    res.json({ ok: true, postId: result.insertId, quality_score: score });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Create post failed" });
  }
});

/* ---------------------------------------------------------
   UPVOTE (TOGGLE)
--------------------------------------------------------- */

router.post("/:id/upvote", async (req, res) => {
  try {
    const postId = req.params.id;
    const { user_id } = req.body;

    if (!user_id)
      return res.status(400).json({ error: "Missing user_id" });

    const [downvoted] = await pool.query(
      "SELECT id FROM post_downvotes WHERE post_id = ? AND user_id = ?",
      [postId, user_id]
    );
    if (downvoted.length > 0)
      return res.status(400).json({ error: "Remove downvote first" });

    const [existing] = await pool.query(
      "SELECT id FROM post_upvotes WHERE post_id = ? AND user_id = ?",
      [postId, user_id]
    );

    if (existing.length > 0) {
      await pool.query(
        "DELETE FROM post_upvotes WHERE post_id = ? AND user_id = ?",
        [postId, user_id]
      );
      await pool.query(
        "UPDATE posts SET upvotes = upvotes - 1 WHERE id = ? AND upvotes > 0",
        [postId]
      );
    } else {
      await pool.query(
        "INSERT INTO post_upvotes (post_id, user_id) VALUES (?,?)",
        [postId, user_id]
      );
      await pool.query(
        "UPDATE posts SET upvotes = upvotes + 1 WHERE id = ?",
        [postId]
      );
    }

    const [[row]] = await pool.query(
      "SELECT body, upvotes, downvotes FROM posts WHERE id = ?",
      [postId]
    );

    const score = computeQualityScore(row.body, row.upvotes, row.downvotes);
    await pool.query(
      "UPDATE posts SET quality_score = ? WHERE id = ?",
      [score, postId]
    );

    res.json({
      ok: true,
      upvotes: row.upvotes,
      downvotes: row.downvotes,
      quality_score: score,
      message: existing.length > 0 ? "upvote removed" : "upvoted"
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Upvote failed" });
  }
});

/* ---------------------------------------------------------
   DOWNVOTE (TOGGLE)
--------------------------------------------------------- */

router.post("/:id/downvote", async (req, res) => {
  try {
    const postId = req.params.id;
    const { user_id } = req.body;

    if (!user_id)
      return res.status(400).json({ error: "Missing user_id" });

    const [upvoted] = await pool.query(
      "SELECT id FROM post_upvotes WHERE post_id = ? AND user_id = ?",
      [postId, user_id]
    );
    if (upvoted.length > 0)
      return res.status(400).json({ error: "Remove upvote first" });

    const [existing] = await pool.query(
      "SELECT id FROM post_downvotes WHERE post_id = ? AND user_id = ?",
      [postId, user_id]
    );

    if (existing.length > 0) {
      await pool.query(
        "DELETE FROM post_downvotes WHERE post_id = ? AND user_id = ?",
        [postId, user_id]
      );
      await pool.query(
        "UPDATE posts SET downvotes = downvotes - 1 WHERE id = ? AND downvotes > 0",
        [postId]
      );
    } else {
      await pool.query(
        "INSERT INTO post_downvotes (post_id, user_id) VALUES (?,?)",
        [postId, user_id]
      );
      await pool.query(
        "UPDATE posts SET downvotes = downvotes + 1 WHERE id = ?",
        [postId]
      );
    }

    const [[row]] = await pool.query(
      "SELECT body, upvotes, downvotes FROM posts WHERE id = ?",
      [postId]
    );

    const score = computeQualityScore(row.body, row.upvotes, row.downvotes);
    await pool.query(
      "UPDATE posts SET quality_score = ? WHERE id = ?",
      [score, postId]
    );

    res.json({
      ok: true,
      upvotes: row.upvotes,
      downvotes: row.downvotes,
      quality_score: score,
      message: existing.length > 0 ? "downvote removed" : "downvoted"
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Downvote failed" });
  }
});

/* ---------------------------------------------------------
   CLAIM REWARD
--------------------------------------------------------- */

router.post("/:id/claim", async (req, res) => {
  try {
    const postId = req.params.id;
    const { user_id } = req.body;

    if (!user_id)
      return res.status(400).json({ error: "Missing user_id" });

    const [[post]] = await pool.query(
      "SELECT * FROM posts WHERE id = ?",
      [postId]
    );
    if (!post)
      return res.status(404).json({ error: "Post not found" });

    const [[user]] = await pool.query(
      "SELECT * FROM users WHERE id = ?",
      [user_id]
    );
    if (!user || !user.wallet_address)
      return res.status(400).json({ error: "Wallet not set" });

    const [[claimed]] = await pool.query(
      "SELECT id FROM rewards WHERE post_id = ? AND user_id = ?",
      [postId, user_id]
    );
    if (claimed)
      return res.status(400).json({ error: "Reward already claimed" });

    const tokens = Number((post.quality_score * 0.1).toFixed(4));
    if (tokens <= 0)
      return res.status(400).json({ error: "Quality too low" });

    const tx = await distributor.award(
      user.wallet_address,
      ethers.parseUnits(tokens.toString(), 18),
      Number(postId)
    );
    const receipt = await tx.wait();

    await pool.query(
      "INSERT INTO rewards (user_id, post_id, tokens_awarded, tx_hash) VALUES (?,?,?,?)",
      [user_id, postId, tokens, receipt.hash]
    );

    res.json({
      ok: true,
      txHash: receipt.hash,
      tokens_awarded: tokens
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Claim failed", details: err.message });
  }
});

module.exports = router;
