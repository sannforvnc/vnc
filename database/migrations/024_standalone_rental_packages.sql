-- All catalog packages activate a rental. Historical grants and invoice snapshots are untouched.
update packages set addon = false where addon is distinct from false;
