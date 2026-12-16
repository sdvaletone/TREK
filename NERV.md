# TREK (NERV fork)

Fork of [liketrek/TREK](https://github.com/liketrek/TREK), the self-hosted travel planner, carrying a few patches for the owner's home lab. Upstream's README is left untouched so syncs stay clean.

## Used by

NERV's `svc_trek` role builds the image on the NUC from a fork tag: `svc_trek_fork_tag: 5.2.2-nerv.2` in `ansible/roles/svc_trek/defaults/main.yml`. See [NERV repos](https://github.com/sdvaletone/NERV/blob/main/docs/repos.md).

## What differs from upstream (5.2.2-nerv.2, on v5.2.2)

- PDF export: dark mode switch in the preview; the dark PDF map no longer inverts the route.
- Costs can be hidden per trip member (owner-only visibility column, API guard, booking price scrub), with tests, schema and translations for every locale.

Branches: `nerv/5.2.2-dark-pdf` (nerv.1), `nerv/5.2.2-costs-visibility-dark-map` (nerv.2). Older: `5.1.3-nerv.1`, `5.1.4-nerv.1`.

## Build / update

1. Branch from the upstream release tag as `nerv/<upstream>-<topic>` and commit the change.
2. Tag it `<upstream>-nerv.N` (for example `5.2.2-nerv.3`) and push the tag.
3. In NERV, bump `svc_trek_fork_tag` and `svc_trek_image` (`ansible/roles/svc_trek/defaults/main.yml`) and `image` in `docker/nuc/trek/docker-compose.yml` to the new tag, then deploy `svc_trek`. The role skips the build if the image already exists. Never track a moving branch.

## Related

[NERV](https://github.com/sdvaletone/NERV) · upstream [liketrek/TREK](https://github.com/liketrek/TREK)
