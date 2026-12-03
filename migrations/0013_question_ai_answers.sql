-- One AI answer per question, written on request after reading the question
-- and its photos, documents, audio and video. Cleared when the question is edited.
create table if not exists question_ai_answers (
  question_id integer primary key references questions (id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now()
);
