---
name: release
description: Release @olivierzal/melcloud-api, stable or alpha, then adopt it in com.melcloud and melcloud-mcp.
disable-model-invocation: true
---

# Release, then adopt

Publishing is not done until the hosts adopt: they pin this library
exactly, and nothing reaches a user before that.

## A stable release

1. Version by the contract. A changed public shape is a major even when
   both hosts already comply.
2. The pull request that carries the change also bumps `version`
   (`npm version X.Y.Z --no-git-tag-version`), moves the entries of
   `## [Unreleased]` in CHANGELOG.md under `## [X.Y.Z] - YYYY-MM-DD`, and
   ends its title with `(X.Y.Z)`.
3. Once it is merged, publish the GitHub release `vX.Y.Z` on that commit
   of `main`. `publish.yml` first waits for the CI of that commit, then
   publishes under `latest`.
4. Follow `publish.yml` and `docs.yml` to their end.
5. Prove it through the registry,
   `npm view @olivierzal/melcloud-api@X.Y.Z version`, before saying it is
   published.

SECURITY.md names no version, on purpose: nothing to move there.

## An alpha

`main` keeps the target stable version. The release needs a CI run on its
commit, so the branch needs a pull request; a draft will do. Bump and
commit before tagging.

```sh title="alpha"
git switch -c release/41.0.0-alpha.0
npm version 41.0.0-alpha.0 --no-git-tag-version
git commit -am 'chore(release): 41.0.0-alpha.0'
git push -u origin release/41.0.0-alpha.0
gh pr create --draft --fill
gh release create v41.0.0-alpha.0 --target release/41.0.0-alpha.0 --prerelease
```

It is published under `next`. Close the pull request once it is out.

## Adopt, one pull request per host

1. In com.melcloud and in melcloud-mcp, move the exact pin, then run the
   host's whole suite. The breaking surface of a major is its CHANGELOG
   section.
2. In com.melcloud, a module that joins a page's bundle fails
   `tests/unit/webview-floor.test.ts`: read it against
   `WEBVIEW_FLOOR_FILES` here before naming it there.
3. Ask whether the fix concerns `heatzy-api` too, in its code.
