# Taste signal discipline

A signal's `discipline` is what its text is **about**, not where it was written or what the repository builds.

| About | `discipline` |
| :---- | :----------- |
| How code is written, structured or reviewed: naming, layering, file placement, types, errors, data models, comments | `Code` |
| An email the user or their product sends: subject line, structure, layout, register, recipients and copies, call to action, signature | `Email` |
| A document: a doc, spec, design doc, README, skill file, pull request description, release notes, deck or slide notes | `Writing` |
| The work a custom discipline's covers line names, such as a slide's layout | that discipline's `td_` id, ahead of the nearest product discipline |
| How the product looks or behaves: layout, controls, flows, copy | the product's own: `WebUi`, `MobileApp`, `VideoEditing` or `ImageGeneration` |

A comment on a pull request about the app's behavior is the product's discipline; one about the code of a web app is `Code`. A note on an outreach draft or a sign-up email is `Email`; the same note about the copy on a web page is the product's discipline, and about a design doc or a pull request description `Writing`. A code comment is `Code`. How the code that renders slides is written is still `Code`. Custom disciplines come from `muggle-local-taste-discipline-list`, or the session's list. A text about both takes the discipline of its main point. Never record `General`: only distilling assigns it.
