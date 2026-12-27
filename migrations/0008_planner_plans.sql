-- spec: F35 (v0.6): har student ka apna planner. Phone aur roll number sirf admin ke liye, kisi public jawab mein nahin
CREATE TABLE planner_students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  roll_number TEXT NOT NULL UNIQUE,
  student_name TEXT NOT NULL,
  student_phone TEXT NOT NULL,
  exam_date TEXT NOT NULL,
  seconds_per_question INTEGER NOT NULL DEFAULT 15 CHECK (seconds_per_question BETWEEN 5 AND 120),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 3),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_planner_students_phone ON planner_students (student_phone);

CREATE TABLE planner_days (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES planner_students(id),
  quiz_date TEXT NOT NULL,
  work TEXT NOT NULL,
  questions_json TEXT NOT NULL,
  question_count INTEGER NOT NULL CHECK (question_count BETWEEN 5 AND 30),
  created_at TEXT NOT NULL,
  UNIQUE (student_id, quiz_date)
);

-- Row test SHURU hote hi banti hai, jama hone tak score, answers_json, submitted_at NULL
CREATE TABLE planner_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day_id INTEGER NOT NULL REFERENCES planner_days(id),
  attempt_number INTEGER NOT NULL CHECK (attempt_number BETWEEN 1 AND 3),
  score INTEGER,
  total_marks INTEGER NOT NULL,
  answers_json TEXT,
  is_final INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  submitted_at TEXT,
  UNIQUE (day_id, attempt_number)
);
