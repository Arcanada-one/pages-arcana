#!/usr/bin/env bash
# Assert this runner can deploy through the root compose broker, and that it
# is not doing so while still holding a retired docker-group escalation.
set -euo pipefail

fail() {
  printf 'runner-broker-preflight: ERROR: %s\n' "$1" >&2
  exit 1
}

broker="${BROKER_PREFLIGHT_BIN:-/usr/local/sbin/arcanada-compose-broker}"
service="${BROKER_PREFLIGHT_SERVICE:-pages-arcana}"
marker="${BROKER_PREFLIGHT_RETIRED_MARKER:-/etc/arcanada/docker-group-retired}"
forbidden_group="${BROKER_PREFLIGHT_FORBIDDEN_GROUP:-docker}"

[[ -f "${broker}" ]] || fail "deploy broker is not installed at ${broker}"
[[ ! -L "${broker}" ]] || fail "deploy broker path is a symlink"
[[ -x "${broker}" ]] || fail "deploy broker is not executable"

# The broker binds the runner; a runner that can rewrite it is not bound. The
# writability test comes first because it holds under ACLs as well as mode bits.
[[ ! -w "${broker}" ]] || fail "deploy broker is writable by this account"
owner="$(stat -c '%U' -- "${broker}")"
[[ "${owner}" == 'root' ]] || fail "deploy broker is owned by ${owner}, not root"
mode="$(stat -c '%a' -- "${broker}")"
[[ "${mode}" == '755' ]] || fail "deploy broker mode is ${mode}, expected 755"

if [[ "${BROKER_PREFLIGHT_TEST_MODE:-0}" == "1" ]]; then
  effective_groups="${BROKER_PREFLIGHT_EFFECTIVE_GROUPS:-}"
else
  effective_groups="$(id -nG)"
fi

if [[ -e "${marker}" ]]; then
  case " ${effective_groups} " in
    *" ${forbidden_group} "*)
      fail "runner is still in the ${forbidden_group} group after it was retired on this host"
      ;;
  esac
else
  printf 'runner-broker-preflight: NOTE: %s absent — %s group membership not yet retired on this host\n' \
    "${marker}" "${forbidden_group}"
fi

# Prove the sudo grant resolves with the cheapest read-only broker action.
if [[ "${BROKER_PREFLIGHT_TEST_MODE:-0}" != "1" ]]; then
  sudo -n "${broker}" "${service}" ps >/dev/null ||
    fail "sudo -n ${broker} ${service} ps failed — broker grant or checkout is not usable"
fi

printf 'runner-broker-preflight: broker install, ownership, group state and sudo grant checks passed\n'
