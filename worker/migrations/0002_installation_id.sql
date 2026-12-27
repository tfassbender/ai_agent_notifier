-- Firebase addresses devices by installation ID now, registration tokens are deprecated.
ALTER TABLE watches RENAME COLUMN fcm_token TO fid;
