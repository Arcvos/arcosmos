-- Whether an assignment's students may stop and carry on another day. A student's place is in
-- their browser, never here: this says how long the site keeps it there. Off, as every
-- assignment was before this: in the tab, so closing it forgets their place, which suits a
-- shared lab computer. On: in the browser, for 30 days after their last answer
-- (frontend/src/components/labs/saved.ts).

alter table lab_assignments
    add column finish_later boolean not null default false;
