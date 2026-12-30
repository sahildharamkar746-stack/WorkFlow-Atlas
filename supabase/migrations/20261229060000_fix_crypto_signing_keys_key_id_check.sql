begin;

-- Corrective forward-only migration for PostgreSQL 17 compatibility (SQLSTATE 2201B):
-- PostgreSQL POSIX regular expressions enforce RE_DUP_MAX = 255, rejecting {1,256}.
-- Preserve exact 1..256 non-whitespace, non-control character semantics using
-- char_length(key_id) between 1 and 256 and negated character-class match !~ '[\s[:cntrl:]]'.
alter table public.crypto_signing_keys
  drop constraint if exists crypto_signing_keys_key_id_check,
  add constraint crypto_signing_keys_key_id_check
    check (char_length(key_id) between 1 and 256 and key_id !~ '[\s[:cntrl:]]');

commit;
