# GitHub

Optional. On the Mac:

1. **Settings › GitHub › Open GitHub to create the token.** The form on GitHub is
   filled in for you: two permissions, *Contents* and *Pull requests*, and 30 days until it
   expires. Under *Repository access*, choose **Only select repositories** and pick the
   ones Hermes may work on. Press **Generate token** and copy it.
2. Paste it on the Hermes page and press **Check token**. Hermes refuses a token that
   can do more.
3. Give the agent the skill it uses. It is in a git checkout, not in the release's
   source archive:
   ```bash
   mkdir -p ~/.hermes/skills/autonomous-ai-agents
   cp -R skills-snapshot/autonomous-ai-agents/github-sandbox ~/.hermes/skills/autonomous-ai-agents/
   ```
4. Set a branch rule on your default branch. The same page has a ready-made one, under
   **Protect the default branch**.

Then ask the agent for a change in one of those repositories. It appears on
Settings › GitHub and in Needs you, and nothing is pushed until you approve it. That page
also lists what needs your attention, your repositories and the recent pushes.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
