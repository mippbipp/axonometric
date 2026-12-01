# Review bots

Greptile reviews every pull request in this repository. `.greptile/config.json` and `.greptile/files.json` configure it.

## When Greptile reviews

Greptile reviews a pull request when it opens, draft or ready, and when it is marked ready. It does not review later pushes by itself. After you push a fix, comment on the pull request to ask for a review:

```sh
gh pr comment <pr> --body "@greptileai review"
```

A review takes 2 to 9 minutes. It reports as the `Greptile Review` check, a summary comment and one review thread per finding. The check fails when the score is below 5/5.

## When a pull request is ready to merge

A pull request needs a summary comment that says `Confidence Score: 5/5`, with the head commit as its "Last reviewed commit", before it merges. The maintainer decides when to merge, and can waive the score. Greptile edits the same summary comment on each review, so read the commit it names before you trust the score.

Read the summary, then the open threads:

```sh
gh api repos/mippbipp/axonometric/issues/<pr>/comments \
  --jq '.[] | select(.user.login | test("greptile")) | .body'
gh api graphql -F pr=<pr> -f query='
  query($pr: Int!) {
    repository(owner: "mippbipp", name: "axonometric") {
      pullRequest(number: $pr) {
        reviewThreads(first: 50) {
          nodes { id isResolved comments(first: 1) { nodes { databaseId path line body } } }
        }
      }
    }
  }' --jq '.data.repository.pullRequest.reviewThreads.nodes[] | select(.isResolved | not)'
```

## Answering a finding

Each finding is a claim about the code. Run the input or the sequence it describes against the head commit before you decide.

1. If the claim holds, fix it with a test that fails before the fix.
2. If the claim doesn't hold, change no code. Write down the command you ran and what it printed.
3. Push every fix in one batch.
4. Reply on each thread with the fixing commit, or with the command and its output. Write the reply to a file and pass the file, so the shell never reads the reply's quotes or backticks:

   ```sh
   gh api repos/mippbipp/axonometric/pulls/<pr>/comments/<databaseId>/replies -F body=@reply.md
   ```

5. Resolve each thread you answered:

   ```sh
   gh api graphql -f id=<thread id> -f query='
     mutation($id: ID!) { resolveReviewThread(input: { threadId: $id }) { thread { isResolved } } }'
   ```

6. Comment `@greptileai review`, and wait for the review of the new head commit.

If no review of the head commit arrives within 15 minutes of the comment, tell the maintainer instead of asking again. When Greptile replies that the account has used all its credits, tell the maintainer.
