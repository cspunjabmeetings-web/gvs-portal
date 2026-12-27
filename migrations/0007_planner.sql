-- spec: F35 (Study Planner Quiz, v0.5). Phone aur access key sirf admin ke liye; kisi public jawab mein nahin
CREATE TABLE daily_quizzes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day_number INTEGER NOT NULL,
  quiz_date TEXT NOT NULL UNIQUE,
  topic TEXT NOT NULL,
  questions_json TEXT NOT NULL,
  seconds_per_question INTEGER NOT NULL DEFAULT 15 CHECK (seconds_per_question BETWEEN 5 AND 120),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 3),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE quiz_access_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_name TEXT NOT NULL,
  student_phone TEXT NOT NULL UNIQUE,
  access_key TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

-- Row test SHURU hote hi banti hai (owner ka faisla 1a); jama hone tak score, answers_json, submitted_at NULL
CREATE TABLE daily_quiz_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quiz_id INTEGER NOT NULL REFERENCES daily_quizzes(id),
  access_key_id INTEGER NOT NULL REFERENCES quiz_access_keys(id),
  student_name TEXT NOT NULL,
  attempt_number INTEGER NOT NULL CHECK (attempt_number BETWEEN 1 AND 3),
  score INTEGER,
  total_marks INTEGER NOT NULL DEFAULT 10,
  answers_json TEXT,
  is_final INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  submitted_at TEXT,
  UNIQUE (quiz_id, access_key_id, attempt_number)
);

CREATE INDEX idx_quiz_attempts_key ON daily_quiz_attempts (access_key_id);
