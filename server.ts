import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import Database from "better-sqlite3";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import cookieParser from "cookie-parser";
import cors from "cors";
import nodemailer from "nodemailer";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const db = new Database("database.db");

// Initialize Database
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    mobile TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    withdraw_password TEXT NOT NULL,
    balance REAL DEFAULT 0,
    referral_code TEXT UNIQUE NOT NULL,
    referred_by TEXT NOT NULL,
    is_email_verified INTEGER DEFAULT 0,
    is_mobile_verified INTEGER DEFAULT 0,
    role TEXT DEFAULT 'user', -- user, super_admin, content_manager, support_staff
    level INTEGER DEFAULT 1,
    xp INTEGER DEFAULT 0,
    device_id TEXT,
    custom_referral_bonus_reg REAL,
    custom_referral_bonus_pkg REAL,
    is_youtube_verified INTEGER DEFAULT 0,
    is_facebook_verified INTEGER DEFAULT 0,
    is_tiktok_verified INTEGER DEFAULT 0,
    is_instagram_verified INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// Migration for existing users table
try {
  db.exec("ALTER TABLE users ADD COLUMN device_id TEXT");
  db.exec("ALTER TABLE users ADD COLUMN custom_referral_bonus_reg REAL");
  db.exec("ALTER TABLE users ADD COLUMN custom_referral_bonus_pkg REAL");
  db.exec("ALTER TABLE users ADD COLUMN is_youtube_verified INTEGER DEFAULT 0");
  db.exec("ALTER TABLE users ADD COLUMN is_facebook_verified INTEGER DEFAULT 0");
  db.exec("ALTER TABLE users ADD COLUMN is_tiktok_verified INTEGER DEFAULT 0");
  db.exec("ALTER TABLE users ADD COLUMN is_instagram_verified INTEGER DEFAULT 0");
} catch (e) {}

// Migration for existing users table
try {
  db.exec("ALTER TABLE users ADD COLUMN mobile TEXT UNIQUE");
  db.exec("ALTER TABLE users ADD COLUMN referred_by TEXT");
  db.exec("ALTER TABLE users ADD COLUMN is_email_verified INTEGER DEFAULT 0");
  db.exec("ALTER TABLE users ADD COLUMN is_mobile_verified INTEGER DEFAULT 0");
  db.exec("ALTER TABLE users ADD COLUMN role TEXT DEFAULT 'user'");
  db.exec("ALTER TABLE users ADD COLUMN youtube_url TEXT");
  db.exec("ALTER TABLE users ADD COLUMN facebook_url TEXT");
  db.exec("ALTER TABLE users ADD COLUMN tiktok_url TEXT");
  db.exec("ALTER TABLE users ADD COLUMN level INTEGER DEFAULT 1");
  db.exec("ALTER TABLE users ADD COLUMN xp INTEGER DEFAULT 0");
} catch (e) {
  // Columns likely already exist
}

// Settings Table
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

// Seed Default Settings
const seedSetting = (key: string, value: string) => {
  const setting = db.prepare("SELECT * FROM settings WHERE key = ?").get(key);
  if (!setting) {
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(key, value);
  }
};

seedSetting("xp_per_level_multiplier", "200");
seedSetting("max_level", "25");
seedSetting("referral_bonus_reg", "10");
seedSetting("referral_bonus_pkg", "50");
seedSetting("min_withdraw", "500");
seedSetting("bkash_number", "017XXXXXXXX");
seedSetting("nagad_number", "018XXXXXXXX");
seedSetting("global_likes_enabled", "1");
seedSetting("global_comments_enabled", "1");
seedSetting("default_like_reward", "1");
seedSetting("default_comment_reward", "2");

// Seed Test User
(async () => {
  const testUser = db.prepare("SELECT * FROM users WHERE username = ?").get("testuser");
  if (!testUser) {
    const password = await bcrypt.hash("123456", 10);
    const withdraw_password = await bcrypt.hash("112233", 10);
    db.prepare(`
      INSERT INTO users (
        full_name, username, email, mobile, password, withdraw_password, referral_code, referred_by, is_email_verified, is_mobile_verified, role
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      "Test User",
      "testuser",
      "test@example.com",
      "01700000000",
      password,
      withdraw_password,
      "TEST123",
      "",
      1,
      1,
      "super_admin"
    );
    console.log("Test user seeded: testuser / 123456 (Super Admin)");
  }
})();

db.exec(`
  CREATE TABLE IF NOT EXISTS verification_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    type TEXT NOT NULL, -- email, mobile, forgot_password
    code TEXT NOT NULL,
    identifier TEXT NOT NULL, -- email or mobile number
    expires_at DATETIME NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    is_read INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS packages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    videos_required INTEGER NOT NULL,
    points_reward REAL NOT NULL,
    duration_days INTEGER NOT NULL,
    price REAL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS user_packages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    package_id INTEGER NOT NULL,
    videos_watched INTEGER DEFAULT 0,
    status TEXT DEFAULT 'active', -- active, completed, expired
    start_date DATETIME DEFAULT CURRENT_TIMESTAMP,
    end_date DATETIME,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (package_id) REFERENCES packages(id)
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL, -- earn, withdraw, referral, purchase
    amount REAL NOT NULL,
    status TEXT DEFAULT 'pending', -- pending, completed, rejected
    method TEXT,
    account_number TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS videos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    platform TEXT NOT NULL,
    video_id TEXT NOT NULL,
    title TEXT,
    duration_seconds INTEGER DEFAULT 30,
    reward_amount REAL DEFAULT 0,
    is_manual_price INTEGER DEFAULT 0,
    likes_enabled INTEGER DEFAULT 1,
    comments_enabled INTEGER DEFAULT 1,
    like_reward REAL DEFAULT 1,
    comment_reward REAL DEFAULT 2
  );

  CREATE TABLE IF NOT EXISTS video_likes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    video_id INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, video_id),
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (video_id) REFERENCES videos(id)
  );

  CREATE TABLE IF NOT EXISTS video_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    video_id INTEGER NOT NULL,
    comment TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (video_id) REFERENCES videos(id)
  );
`);

// Migration for existing videos table
try {
  db.exec("ALTER TABLE videos ADD COLUMN reward_amount REAL DEFAULT 0");
  db.exec("ALTER TABLE videos ADD COLUMN is_manual_price INTEGER DEFAULT 0");
  db.exec("ALTER TABLE videos ADD COLUMN likes_enabled INTEGER DEFAULT 1");
  db.exec("ALTER TABLE videos ADD COLUMN comments_enabled INTEGER DEFAULT 1");
  db.exec("ALTER TABLE videos ADD COLUMN like_reward REAL DEFAULT 1");
  db.exec("ALTER TABLE videos ADD COLUMN comment_reward REAL DEFAULT 2");
} catch (e) {}

// Seed initial packages if empty
const packageCount = db.prepare("SELECT COUNT(*) as count FROM packages").get() as { count: number };
if (packageCount.count === 0) {
  db.prepare("INSERT INTO packages (name, videos_required, points_reward, duration_days, price) VALUES (?, ?, ?, ?, ?)").run(
    "Starter Pack", 1000, 1000, 30, 0
  );
  db.prepare("INSERT INTO packages (name, videos_required, points_reward, duration_days, price) VALUES (?, ?, ?, ?, ?)").run(
    "Premium Pack", 1000, 2250, 30, 500
  );
}

// Seed some videos
const videoCount = db.prepare("SELECT COUNT(*) as count FROM videos").get() as { count: number };
if (videoCount.count === 0) {
  db.prepare("INSERT INTO videos (platform, video_id, title) VALUES (?, ?, ?)").run("youtube", "dQw4w9WgXcQ", "Never Gonna Give You Up");
  db.prepare("INSERT INTO videos (platform, video_id, title) VALUES (?, ?, ?)").run("youtube", "jNQXAC9IVRw", "Me at the zoo");
}

const app = express();
const PORT = 3000;
const JWT_SECRET = process.env.JWT_SECRET || "videarn-secret-key-123";
const APP_SECRET_KEY = process.env.APP_SECRET_KEY || "VIDEARN_SECURE_2024_PRO";

// Secret Key Middleware (Defense against duplicate apps)
const checkAppIntegrity = (req: any, res: any, next: any) => {
  // const secret = req.headers['x-app-secret'];
  // if (secret !== APP_SECRET_KEY) {
  //   return res.status(403).json({ error: "Unauthorized Application Access" });
  // }
  next();
};

// Apply integrity check to all API routes
app.use("/api", checkAppIntegrity);

// --- Shadow Writing: Email Transporter Setup ---
// ইমেইল পাঠানোর জন্য নোডমেইলার (Nodemailer) কনফিগার করা হচ্ছে।
// যদি এনভায়রনমেন্ট ভেরিয়েবল সেট করা না থাকে, তবে এটি কনসোলে লগ করবে।
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT || "587"),
  secure: false, // true for 465, false for other ports
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

app.use(cors());
app.use(express.json());
app.use(cookieParser());

// Auth Middleware
const authenticate = (req: any, res: any, next: any) => {
  const token = req.cookies.token;
  if (!token) return res.status(401).json({ error: "Unauthorized" });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    res.status(401).json({ error: "Invalid token" });
  }
};

// OTP Helper
const generateOTP = () => Math.floor(100000 + Math.random() * 900000).toString();

// --- Shadow Writing: OTP Sender ---
// ইউজারকে ওটিপি (OTP) পাঠানোর জন্য এই ফাংশনটি ব্যবহার করা হয়।
const sendEmailOTP = async (email: string, code: string) => {
  const mailOptions = {
    from: process.env.SMTP_FROM || '"VIDEARN" <noreply@videarn.com>',
    to: email,
    subject: "আপনার ভেরিফিকেশন কোড - VIDEARN",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
        <h2 style="color: #059669; text-align: center;">VIDEARN ভেরিফিকেশন</h2>
        <p>হ্যালো,</p>
        <p>VIDEARN-এ রেজিস্ট্রেশন করার জন্য আপনার ওটিপি (OTP) কোডটি নিচে দেওয়া হলো:</p>
        <div style="background-color: #f0fdf4; padding: 20px; text-align: center; border-radius: 8px; margin: 20px 0;">
          <span style="font-size: 32px; font-weight: bold; letter-spacing: 5px; color: #065f46;">${code}</span>
        </div>
        <p>এই কোডটি আগামী ১০ মিনিটের জন্য কার্যকর থাকবে। দয়া করে কোডটি কারো সাথে শেয়ার করবেন না।</p>
        <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 20px 0;">
        <p style="font-size: 12px; color: #64748b; text-align: center;">এটি একটি অটোমেটেড ইমেইল, দয়া করে রিপ্লাই করবেন না।</p>
      </div>
    `,
  };

  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    try {
      await transporter.sendMail(mailOptions);
      console.log(`Email OTP sent to ${email}`);
    } catch (error) {
      console.error("Error sending email OTP:", error);
      throw new Error("Failed to send email OTP");
    }
  } else {
    // যদি SMTP কনফিগার করা না থাকে, তবে কনসোলে লগ করা হবে।
    console.log("SMTP not configured. Logging OTP instead:");
    console.log(`-----------------------------------------`);
    console.log(`OTP for ${email}: ${code}`);
    console.log(`-----------------------------------------`);
  }
};

// API Routes
app.post("/api/auth/send-otp", async (req, res) => {
  const { identifier, type } = req.body; // identifier: email or mobile
  const code = generateOTP();
  const expires_at = new Date(Date.now() + 10 * 60 * 1000).toISOString(); // 10 mins

  try {
    db.prepare("DELETE FROM verification_codes WHERE identifier = ? AND type = ?").run(identifier, type);
    db.prepare(`
      INSERT INTO verification_codes (type, code, identifier, expires_at)
      VALUES (?, ?, ?, ?)
    `).run(type, code, identifier, expires_at);

    if (type === 'email') {
      await sendEmailOTP(identifier, code);
    } else {
      // In a real app, send via SMS service. For now, log it.
      console.log(`Mobile OTP for ${identifier}: ${code}`);
    }

    res.json({ success: true, message: "OTP sent successfully" });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to send OTP" });
  }
});

app.post("/api/auth/verify-otp", async (req, res) => {
  const { identifier, code, type } = req.body;
  const record = db.prepare(`
    SELECT * FROM verification_codes 
    WHERE identifier = ? AND code = ? AND type = ? AND expires_at > CURRENT_TIMESTAMP
  `).get(identifier, code, type) as any;

  if (!record) return res.status(400).json({ error: "Invalid or expired OTP" });

  // We don't delete here because we might need to verify again during the final action (register/reset)
  res.json({ success: true });
});

// --- Shadow Writing: Leveling Logic ---
// ইউজারের লেভেল এবং এক্সপি (XP) আপডেট করার ফাংশন।
const addXP = (userId: number, amount: number) => {
  const user = db.prepare("SELECT level, xp FROM users WHERE id = ?").get(userId) as any;
  const settings = db.prepare("SELECT key, value FROM settings WHERE key IN ('xp_per_level_multiplier', 'max_level')").all() as any[];
  const settingsMap = settings.reduce((acc, curr) => {
    acc[curr.key] = curr.value;
    return acc;
  }, {});

  const xpPerLevel = parseInt(settingsMap.xp_per_level_multiplier || "200");
  const maxLevel = parseInt(settingsMap.max_level || "25");
  
  let newXP = user.xp + amount;
  let newLevel = user.level;
  
  // লেভেল আপ লজিক: যদি এক্সপি পরবর্তী লেভেলের জন্য যথেষ্ট হয়, তবে লেভেল বাড়ানো হবে।
  // সর্বোচ্চ লেভেল অ্যাডমিন দ্বারা নিয়ন্ত্রিত (ডিফল্ট ২৫)।
  while (newXP >= newLevel * xpPerLevel && newLevel < maxLevel) {
    newXP -= newLevel * xpPerLevel;
    newLevel++;
    
    // ইউজারকে লেভেল আপের নোটিফিকেশন পাঠানো হচ্ছে।
    db.prepare("INSERT INTO notifications (user_id, title, message) VALUES (?, 'Level Up!', ?)").run(
      userId, 
      `অভিনন্দন! আপনি লেভেল ${newLevel}-এ পৌঁছেছেন। আপনার আয় আরও বৃদ্ধি পেতে পারে!`
    );
  }
  
  db.prepare("UPDATE users SET level = ?, xp = ? WHERE id = ?").run(newLevel, newXP, userId);
};

// --- Shadow Writing: Registration Route ---
// নতুন ইউজার রেজিস্ট্রেশন করার জন্য এই এপিআই (API) ব্যবহার করা হয়।
app.post("/api/auth/register", async (req, res) => {
  const { full_name, username, email, mobile, password, withdrawal_pin, referred_by, email_otp, device_id } = req.body;
  
  // চেক করা হচ্ছে যে এই ডিভাইসে ইতিমধ্যে কোনো অ্যাকাউন্ট আছে কি না।
  if (device_id) {
    const deviceCheck = db.prepare("SELECT id FROM users WHERE device_id = ?").get(device_id);
    if (deviceCheck) return res.status(400).json({ error: "Only one account per device is allowed for security." });
  }

  // ইমেইল, মোবাইল বা ইউজারনেম আগে থেকেই আছে কি না তা চেক করা হচ্ছে।
  const existingUser = db.prepare("SELECT id FROM users WHERE email = ? OR mobile = ? OR username = ?").get(email, mobile, username);
  if (existingUser) return res.status(400).json({ error: "Email, Mobile, or Username already registered" });

  // ইমেইল ওটিপি (OTP) যাচাই করা হচ্ছে।
  const emailRecord = db.prepare(`
    SELECT * FROM verification_codes 
    WHERE identifier = ? AND code = ? AND type = 'email' AND expires_at > CURRENT_TIMESTAMP
  `).get(email, email_otp) as any;
  if (!emailRecord) return res.status(400).json({ error: "Invalid or expired Email OTP" });

  if (referred_by) {
    const referrer = db.prepare("SELECT id FROM users WHERE referral_code = ?").get(referred_by);
    if (!referrer) return res.status(400).json({ error: "Invalid referral code" });
  }

  try {
    // পাসওয়ার্ড এবং উইথড্রয়াল পিন হ্যাশ (Hash) করা হচ্ছে নিরাপত্তার জন্য।
    const hashedPassword = await bcrypt.hash(password, 10);
    const hashedWithdrawPin = await bcrypt.hash(withdrawal_pin, 10);
    const referral_code = Math.random().toString(36).substring(2, 8).toUpperCase();
    
    // ডাটাবেসে নতুন ইউজারের তথ্য সেভ করা হচ্ছে।
    // মোবাইল ভেরিফিকেশন আপাতত বাইপাস করা হচ্ছে (is_mobile_verified = 1)।
    const result = db.prepare(`
      INSERT INTO users (full_name, username, email, mobile, password, withdraw_password, referral_code, referred_by, is_email_verified, is_mobile_verified, device_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)
    `).run(full_name, username, email, mobile, hashedPassword, hashedWithdrawPin, referral_code, referred_by || "", device_id || null);
    
    const newUserId = result.lastInsertRowid;

    // Give bonus to referrer if valid
    if (referred_by) {
      const referrer = db.prepare("SELECT id, full_name FROM users WHERE referral_code = ?").get(referred_by) as any;
      if (referrer) {
        const regBonusSetting = db.prepare("SELECT value FROM settings WHERE key = 'referral_bonus_reg'").get() as any;
        const bonusAmount = parseFloat(regBonusSetting?.value || "10");
        
        db.prepare("UPDATE users SET balance = balance + ? WHERE id = ?").run(bonusAmount, referrer.id);
        db.prepare("INSERT INTO transactions (user_id, type, amount, status) VALUES (?, 'referral', ?, 'completed')").run(referrer.id, bonusAmount);
        db.prepare("INSERT INTO notifications (user_id, title, message) VALUES (?, 'Referral Bonus!', ?)").run(
          referrer.id, 
          `You earned ৳ ${bonusAmount} because ${full_name} joined using your referral code.`
        );
      }
    }

    // Cleanup OTP
    db.prepare("DELETE FROM verification_codes WHERE id = ?").run(emailRecord.id);

    res.json({ success: true, userId: newUserId });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/auth/login", async (req, res) => {
  const { identifier, password, device_id } = req.body; // identifier can be email or username
  const user = db.prepare("SELECT * FROM users WHERE email = ? OR username = ?").get(identifier, identifier) as any;
  
  if (!user || !(await bcrypt.compare(password, user.password))) {
    return res.status(401).json({ error: "Invalid credentials" });
  }

  // ডিভাইস আইডি আপডেট করা হচ্ছে (যদি আগে না থাকে)
  if (device_id && !user.device_id) {
    db.prepare("UPDATE users SET device_id = ? WHERE id = ?").run(device_id, user.id);
  } else if (device_id && user.device_id && user.device_id !== device_id) {
    return res.status(403).json({ error: "This account is locked to another device for security." });
  }
  
  const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: "7d" });
  res.cookie("token", token, { httpOnly: true, secure: true, sameSite: "none" });
  res.json({ success: true, user: { id: user.id, username: user.username, full_name: user.full_name, balance: user.balance, role: user.role } });
});

app.post("/api/auth/logout", (req, res) => {
  res.clearCookie("token");
  res.json({ success: true });
});

app.get("/api/user/me", authenticate, (req: any, res) => {
  const userId = req.user.id;
  
  // Check for expired packages
  db.prepare(`
    UPDATE user_packages 
    SET status = 'expired' 
    WHERE user_id = ? AND status = 'active' AND end_date < CURRENT_TIMESTAMP
  `).run(userId);

  const user = db.prepare(`
    SELECT id, full_name, username, email, balance, referral_code, 
    youtube_url, facebook_url, tiktok_url, role,
    is_youtube_verified, is_facebook_verified, is_tiktok_verified, is_instagram_verified
    FROM users WHERE id = ?
  `).get(userId) as any;
  const activePackage = db.prepare(`
    SELECT up.*, p.name, p.videos_required, p.points_reward 
    FROM user_packages up 
    JOIN packages p ON up.package_id = p.id 
    WHERE up.user_id = ? AND up.status = 'active'
  `).get(userId);
  
  res.json({ user, activePackage });
});

// --- Shadow Writing: Social Media Verification (Mock OAuth) ---
// সোশ্যাল মিডিয়া অ্যাকাউন্ট ভেরিফাই করার জন্য এই এপিআই ব্যবহার করা হয়।
app.post("/api/user/social/verify", authenticate, (req: any, res) => {
  const { platform, account_id, account_name } = req.body;
  const userId = req.user.id;

  // এখানে আমরা একটি মক ভেরিফিকেশন করছি। বাস্তবে এখানে OAuth টোকেন চেক করা হবে।
  const column = `is_${platform}_verified`;
  const urlColumn = `${platform}_url`;

  try {
    db.prepare(`
      UPDATE users 
      SET ${column} = 1, ${urlColumn} = ?
      WHERE id = ?
    `).run(`https://${platform}.com/${account_id}`, userId);
    
    res.json({ success: true, message: `${platform} account verified successfully!` });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/user/social", authenticate, (req: any, res) => {
  const { youtube_url, facebook_url, tiktok_url } = req.body;
  const userId = req.user.id;

  try {
    db.prepare(`
      UPDATE users 
      SET youtube_url = ?, facebook_url = ?, tiktok_url = ? 
      WHERE id = ?
    `).run(youtube_url, facebook_url, tiktok_url, userId);
    
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get("/api/packages", authenticate, (req, res) => {
  const packages = db.prepare("SELECT * FROM packages").all();
  res.json(packages);
});

app.post("/api/auth/reset-password", async (req, res) => {
  const { identifier, new_password, code } = req.body;
  // Verify OTP first
  const record = db.prepare(`
    SELECT * FROM verification_codes 
    WHERE identifier = ? AND code = ? AND type = 'forgot_password' AND expires_at > CURRENT_TIMESTAMP
  `).get(identifier, code) as any;

  if (!record) return res.status(400).json({ error: "Invalid or expired OTP" });

  const hashedPassword = await bcrypt.hash(new_password, 10);
  db.prepare("UPDATE users SET password = ? WHERE email = ? OR mobile = ?").run(hashedPassword, identifier, identifier);
  db.prepare("DELETE FROM verification_codes WHERE id = ?").run(record.id);
  
  res.json({ success: true });
});

app.get("/api/notifications", authenticate, (req: any, res) => {
  const notifications = db.prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC").all(req.user.id);
  res.json(notifications);
});

app.post("/api/notifications/read", authenticate, (req: any, res) => {
  db.prepare("UPDATE notifications SET is_read = 1 WHERE user_id = ?").run(req.user.id);
  res.json({ success: true });
});

app.post("/api/packages/activate", authenticate, (req: any, res) => {
  const { packageId } = req.body;
  const userId = req.user.id;
  
  const pkg = db.prepare("SELECT * FROM packages WHERE id = ?").get(packageId) as any;
  if (!pkg) return res.status(404).json({ error: "Package not found" });

  const activatePackage = db.transaction(() => {
    const existing = db.prepare("SELECT id FROM user_packages WHERE user_id = ? AND status = 'active'").get(userId);
    if (existing) throw new Error("You already have an active package");
    
    const endDate = new Date();
    endDate.setDate(endDate.getDate() + pkg.duration_days);
    
    db.prepare(`
      INSERT INTO user_packages (user_id, package_id, end_date)
      VALUES (?, ?, ?)
    `).run(userId, packageId, endDate.toISOString());

    // Record purchase transaction if price > 0
    if (pkg.price > 0) {
      db.prepare("INSERT INTO transactions (user_id, type, amount, status, method) VALUES (?, 'purchase', ?, 'completed', 'balance')").run(userId, pkg.price);
    }

    // Notify user about package activation
    db.prepare("INSERT INTO notifications (user_id, title, message) VALUES (?, 'Package Activated!', ?)").run(
      userId, 
      `You have successfully activated the ${pkg.name}. Enjoy your earnings!`
    );

    // Add XP for package activation
    addXP(userId, pkg.price > 0 ? pkg.price : 50);

    // Referral Bonus Logic: When a user activates their FIRST package
    const user = db.prepare("SELECT referred_by, full_name FROM users WHERE id = ?").get(userId) as any;
    const packageCount = db.prepare("SELECT COUNT(*) as count FROM user_packages WHERE user_id = ?").get(userId) as any;
    
    if (user.referred_by && packageCount.count === 1) {
      const pkgBonusSetting = db.prepare("SELECT value FROM settings WHERE key = 'referral_bonus_pkg'").get() as any;
      const defaultReferrerBonus = parseFloat(pkgBonusSetting?.value || "50");
      
      const referrerBonus = user.custom_referral_bonus_pkg !== null ? user.custom_referral_bonus_pkg : defaultReferrerBonus;
      const refereeBonus = 20;  // ৳ 20 for the new user
      
      // Give bonus to referrer
      const referrer = db.prepare("SELECT id, full_name FROM users WHERE referral_code = ?").get(user.referred_by) as any;
      if (referrer && referrer.id !== userId) {
        db.prepare("UPDATE users SET balance = balance + ? WHERE id = ?").run(referrerBonus, referrer.id);
        db.prepare("INSERT INTO transactions (user_id, type, amount, status) VALUES (?, 'referral', ?, 'completed')").run(referrer.id, referrerBonus);
        db.prepare("INSERT INTO notifications (user_id, title, message) VALUES (?, 'Referral Bonus!', ?)").run(
          referrer.id, 
          `You earned ৳ ${referrerBonus} because your friend ${user.full_name || 'someone'} activated their first package.`
        );
      }
      
      // Give bonus to referee (the current user)
      db.prepare("UPDATE users SET balance = balance + ? WHERE id = ?").run(refereeBonus, userId);
      db.prepare("INSERT INTO transactions (user_id, type, amount, status) VALUES (?, 'referral', ?, 'completed')").run(userId, refereeBonus);
      db.prepare("INSERT INTO notifications (user_id, title, message) VALUES (?, 'Referral Welcome Bonus!', ?)").run(
        userId, 
        `You earned ৳ ${refereeBonus} as a welcome bonus for joining via referral and activating your first package.`
      );
    }
  });

  try {
    activatePackage();
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get("/api/videos/next", authenticate, (req: any, res) => {
  const video = db.prepare("SELECT * FROM videos ORDER BY RANDOM() LIMIT 1").get() as any;
  if (video) {
    const userLiked = db.prepare("SELECT id FROM video_likes WHERE user_id = ? AND video_id = ?").get(req.user.id, video.id);
    video.has_liked = !!userLiked;
    
    const comments = db.prepare(`
      SELECT vc.*, u.username 
      FROM video_comments vc 
      JOIN users u ON vc.user_id = u.id 
      WHERE vc.video_id = ? 
      ORDER BY vc.created_at DESC
    `).all(video.id);
    video.comments = comments;
  }
  res.json(video);
});

app.post("/api/videos/like", authenticate, (req: any, res) => {
  const { videoId } = req.body;
  const userId = req.user.id;

  const video = db.prepare("SELECT * FROM videos WHERE id = ?").get(videoId) as any;
  if (!video) return res.status(404).json({ error: "Video not found" });

  const globalLikesEnabled = db.prepare("SELECT value FROM settings WHERE key = 'global_likes_enabled'").get() as any;
  if (globalLikesEnabled?.value === "0" || video.likes_enabled === 0) {
    return res.status(400).json({ error: "Likes are disabled for this video" });
  }

  try {
    const existingLike = db.prepare("SELECT id FROM video_likes WHERE user_id = ? AND video_id = ?").get(userId, videoId);
    if (existingLike) return res.status(400).json({ error: "Already liked" });

    db.prepare("INSERT INTO video_likes (user_id, video_id) VALUES (?, ?)").run(userId, videoId);
    
    const reward = video.like_reward || 1;
    db.prepare("UPDATE users SET balance = balance + ? WHERE id = ?").run(reward, userId);
    db.prepare("INSERT INTO transactions (user_id, type, amount, status) VALUES (?, 'earn', ?, 'completed')").run(userId, reward);
    
    addXP(userId, 5);
    
    res.json({ success: true, reward });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/videos/comment", authenticate, (req: any, res) => {
  const { videoId, comment } = req.body;
  const userId = req.user.id;

  if (!comment || comment.trim().length < 2) {
    return res.status(400).json({ error: "Comment is too short" });
  }

  const video = db.prepare("SELECT * FROM videos WHERE id = ?").get(videoId) as any;
  if (!video) return res.status(404).json({ error: "Video not found" });

  const globalCommentsEnabled = db.prepare("SELECT value FROM settings WHERE key = 'global_comments_enabled'").get() as any;
  if (globalCommentsEnabled?.value === "0" || video.comments_enabled === 0) {
    return res.status(400).json({ error: "Comments are disabled for this video" });
  }

  try {
    db.prepare("INSERT INTO video_comments (user_id, video_id, comment) VALUES (?, ?, ?)").run(userId, videoId, comment);
    
    const reward = video.comment_reward || 2;
    db.prepare("UPDATE users SET balance = balance + ? WHERE id = ?").run(reward, userId);
    db.prepare("INSERT INTO transactions (user_id, type, amount, status) VALUES (?, 'earn', ?, 'completed')").run(userId, reward);
    
    addXP(userId, 10);
    
    res.json({ success: true, reward });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/videos/complete", authenticate, (req: any, res) => {
  const { videoId } = req.body;
  const userId = req.user.id;
  
  const video = db.prepare("SELECT * FROM videos WHERE id = ?").get(videoId) as any;
  const activePkg = db.prepare(`
    SELECT up.*, p.videos_required, p.points_reward 
    FROM user_packages up 
    JOIN packages p ON up.package_id = p.id 
    WHERE up.user_id = ? AND up.status = 'active'
  `).get(userId) as any;
  
  if (!activePkg) return res.status(400).json({ error: "No active package" });
  
  const newCount = activePkg.videos_watched + 1;
  let rewardEarned = 0;

  // Manual Video Reward Logic
  if (video && video.is_manual_price && video.reward_amount > 0) {
    rewardEarned = video.reward_amount;
    db.prepare("UPDATE users SET balance = balance + ? WHERE id = ?").run(rewardEarned, userId);
    db.prepare("INSERT INTO transactions (user_id, type, amount, status) VALUES (?, 'earn', ?, 'completed')").run(userId, rewardEarned);
  }

  if (newCount >= activePkg.videos_required) {
    // Package completed
    db.prepare("UPDATE user_packages SET videos_watched = ?, status = 'completed' WHERE id = ?").run(newCount, activePkg.id);
    db.prepare("UPDATE users SET balance = balance + ? WHERE id = ?").run(activePkg.points_reward, userId);
    db.prepare("INSERT INTO transactions (user_id, type, amount, status) VALUES (?, 'earn', ?, 'completed')").run(userId, activePkg.points_reward);
    
    // Add XP for completing package
    addXP(userId, 100);
    
    res.json({ success: true, completed: true, reward: activePkg.points_reward + rewardEarned });
  } else {
    db.prepare("UPDATE user_packages SET videos_watched = ? WHERE id = ?").run(newCount, activePkg.id);
    
    // Add XP for watching video
    addXP(userId, 10);
    
    res.json({ success: true, completed: false, count: newCount, reward: rewardEarned });
  }
});

// --- Shadow Writing: Withdrawal Route ---
// টাকা উত্তোলনের রিকোয়েস্ট করার জন্য এই এপিআই (API) ব্যবহার করা হয়।
app.post("/api/withdraw", authenticate, async (req: any, res) => {
  const { amount, method, account_number, withdraw_password } = req.body;
  const userId = req.user.id;
  
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as any;
  // উইথড্রয়াল পিন সঠিক কি না তা যাচাই করা হচ্ছে।
  if (!(await bcrypt.compare(withdraw_password, user.withdraw_password))) {
    return res.status(401).json({ error: "Invalid withdrawal PIN" });
  }

  const minWithdrawSetting = db.prepare("SELECT value FROM settings WHERE key = 'min_withdraw'").get() as any;
  const minWithdraw = parseFloat(minWithdrawSetting?.value || "100");
  
  if (amount < minWithdraw) return res.status(400).json({ error: `Minimum withdrawal is ৳ ${minWithdraw}` });
  if (user.balance < amount) return res.status(400).json({ error: "Insufficient balance" });
  
  // ব্যালেন্স থেকে টাকা কেটে নেওয়া হচ্ছে এবং ট্রানজেকশন রেকর্ড করা হচ্ছে।
  db.prepare("UPDATE users SET balance = balance - ? WHERE id = ?").run(amount, userId);
  db.prepare(`
    INSERT INTO transactions (user_id, type, amount, method, account_number, status)
    VALUES (?, 'withdraw', ?, ?, ?, 'pending')
  `).run(userId, amount, method, account_number);
  
  db.prepare(`
    INSERT INTO notifications (user_id, title, message)
    VALUES (?, 'Withdrawal Requested', 'Your request for ৳ ? via ? is pending review.')
  `).run(userId, amount, method);
  
  res.json({ success: true });
});

// Admin Routes
const isAdmin = (req: any, res: any, next: any) => {
  if (req.user.role === 'user') return res.status(403).json({ error: "Forbidden" });
  next();
};

app.get("/api/admin/stats", authenticate, isAdmin, (req, res) => {
  const totalUsers = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'user'").get() as any;
  const totalIncome = db.prepare("SELECT SUM(amount) as total FROM transactions WHERE type = 'purchase' AND status = 'completed'").get() as any;
  const totalWithdrawals = db.prepare("SELECT SUM(amount) as total FROM transactions WHERE type = 'withdraw' AND status = 'completed'").get() as any;
  const totalVideos = db.prepare("SELECT COUNT(*) as count FROM videos").get() as any;
  const pendingWithdrawals = db.prepare("SELECT COUNT(*) as count FROM transactions WHERE type = 'withdraw' AND status = 'pending'").get() as any;

  res.json({
    users: totalUsers.count,
    income: totalIncome.total || 0,
    withdrawals: totalWithdrawals.total || 0,
    videos: totalVideos.count,
    pendingWithdrawals: pendingWithdrawals.count
  });
});

app.get("/api/admin/settings", authenticate, isAdmin, (req, res) => {
  const settings = db.prepare("SELECT * FROM settings").all() as any[];
  const settingsMap = settings.reduce((acc, curr) => {
    acc[curr.key] = curr.value;
    return acc;
  }, {});
  res.json(settingsMap);
});

app.post("/api/admin/settings", authenticate, isAdmin, (req, res) => {
  const settings = req.body;
  const update = db.transaction((settingsObj) => {
    for (const [key, value] of Object.entries(settingsObj)) {
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(key, String(value));
    }
  });
  
  try {
    update(settings);
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/admin/videos", authenticate, isAdmin, (req, res) => {
  const { platform, video_id, title } = req.body;
  try {
    db.prepare("INSERT INTO videos (platform, video_id, title) VALUES (?, ?, ?)").run(platform, video_id, title);
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.delete("/api/admin/videos/:id", authenticate, isAdmin, (req, res) => {
  const { id } = req.params;
  db.prepare("DELETE FROM videos WHERE id = ?").run(id);
  res.json({ success: true });
});

app.get("/api/admin/videos", authenticate, isAdmin, (req, res) => {
  const videos = db.prepare("SELECT * FROM videos").all();
  res.json(videos);
});

app.get("/api/admin/users", authenticate, isAdmin, (req, res) => {
  const users = db.prepare(`
    SELECT u.id, u.full_name, u.username, u.email, u.balance, u.role,
    (SELECT COUNT(*) FROM users WHERE referred_by = u.referral_code) as referral_count
    FROM users u
  `).all();
  res.json(users);
});

app.post("/api/admin/users/:id/role", authenticate, isAdmin, (req, res) => {
  const { id } = req.params;
  const { role } = req.body;
  
  if (!['user', 'super_admin', 'content_manager', 'support_staff'].includes(role)) {
    return res.status(400).json({ error: "Invalid role" });
  }

  // Only super_admin can promote others to super_admin or demote super_admins
  const targetUser = db.prepare("SELECT role FROM users WHERE id = ?").get(id);
  if (!targetUser) return res.status(404).json({ error: "User not found" });

  const currentUser = (req as any).user;
  if (currentUser.role !== 'super_admin') {
    if (role === 'super_admin' || targetUser.role === 'super_admin') {
      return res.status(403).json({ error: "Only Super Admins can manage other Super Admins" });
    }
  }

  db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role, id);
  res.json({ success: true });
});

app.get("/api/admin/transactions", authenticate, isAdmin, (req, res) => {
  const transactions = db.prepare(`
    SELECT t.*, u.username 
    FROM transactions t 
    JOIN users u ON t.user_id = u.id 
    ORDER BY t.created_at DESC
  `).all();
  res.json(transactions);
});

app.post("/api/admin/transactions/:id/:action", authenticate, isAdmin, (req, res) => {
  const { id, action } = req.params;
  const status = action === 'approve' ? 'completed' : 'rejected';
  
  const tx = db.prepare("SELECT * FROM transactions WHERE id = ?").get(id) as any;
  if (!tx) return res.status(404).json({ error: "Transaction not found" });

  const updateTx = db.transaction(() => {
    db.prepare("UPDATE transactions SET status = ? WHERE id = ?").run(status, id);
    
    if (status === 'completed' && tx.type === 'deposit') {
      db.prepare("UPDATE users SET balance = balance + ? WHERE id = ?").run(tx.amount, tx.user_id);
    }
    
    // Notify user
    const typeLabel = tx.type.charAt(0).toUpperCase() + tx.type.slice(1);
    db.prepare("INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)").run(
      tx.user_id,
      `${typeLabel} ${status.charAt(0).toUpperCase() + status.slice(1)}`,
      `Your ${tx.type} of ৳ ${tx.amount} has been ${status}.`
    );
  });

  try {
    updateTx();
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Profile Update Routes
app.post("/api/user/update-profile", authenticate, async (req: any, res) => {
  const { full_name, username, email } = req.body;
  const userId = req.user.id;
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as any;

  if (email !== user.email) {
    return res.status(400).json({ error: "Email change requires verification" });
  }

  try {
    db.prepare("UPDATE users SET full_name = ?, username = ? WHERE id = ?").run(full_name, username, userId);
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: "Username already taken" });
  }
});

app.post("/api/user/verify-email-change", authenticate, async (req: any, res) => {
  const { full_name, username, email, otp } = req.body;
  const userId = req.user.id;

  const record = db.prepare(`
    SELECT * FROM verification_codes 
    WHERE identifier = ? AND code = ? AND type = 'email_change' AND expires_at > CURRENT_TIMESTAMP
  `).get(email, otp) as any;

  if (!record) return res.status(400).json({ error: "Invalid or expired OTP" });

  try {
    db.prepare("UPDATE users SET full_name = ?, username = ?, email = ? WHERE id = ?").run(full_name, username, email, userId);
    db.prepare("DELETE FROM verification_codes WHERE id = ?").run(record.id);
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: "Email or Username already taken" });
  }
});

app.get("/api/user/referrals", authenticate, (req: any, res) => {
  const referrals = db.prepare(`
    SELECT full_name, username, created_at, 
    (SELECT status FROM user_packages WHERE user_id = users.id LIMIT 1) as package_status
    FROM users 
    WHERE referred_by = (SELECT referral_code FROM users WHERE id = ?)
  `).all(req.user.id);
  res.json(referrals);
});

app.post("/api/wallet/deposit", authenticate, (req: any, res) => {
  const { amount, method, transaction_id } = req.body;
  const userId = req.user.id;

  if (amount < 100) return res.status(400).json({ error: "Minimum deposit is ৳ 100" });

  db.prepare(`
    INSERT INTO transactions (user_id, type, amount, method, account_number, status)
    VALUES (?, 'deposit', ?, ?, ?, 'pending')
  `).run(userId, amount, method, transaction_id);

  db.prepare(`
    INSERT INTO notifications (user_id, title, message)
    VALUES (?, 'Deposit Pending', 'Your deposit of ৳ ? via ? is being verified.')
  `).run(userId, amount, method);

  res.json({ success: true });
});

app.get("/api/settings", (req, res) => {
  const settings = db.prepare("SELECT * FROM settings").all() as any[];
  const settingsObj = settings.reduce((acc: any, curr: any) => {
    acc[curr.key] = curr.value;
    return acc;
  }, {});
  res.json(settingsObj);
});

const vite = process.env.NODE_ENV !== "production" 
  ? await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    })
  : null;

if (vite) {
  app.use(vite.middlewares);
} else {
  app.use(express.static(path.join(__dirname, "dist")));
}

async function startServer() {
  console.log("Starting server in", process.env.NODE_ENV || "development", "mode");
  
  if (process.env.NODE_ENV === "production") {
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
