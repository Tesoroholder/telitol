-- TeliTol AI can look at a photo: photos uploaded for AI chats, and the
-- message each one was sent with.
alter table images drop constraint if exists images_purpose_chk;
alter table images add constraint images_purpose_chk
  check (purpose in ('question', 'answer', 'avatar', 'connect', 'ai'));

alter table laya_messages add column if not exists image_id integer references images (id) on delete set null;
create index if not exists laya_messages_image_idx on laya_messages (image_id) where image_id is not null;
