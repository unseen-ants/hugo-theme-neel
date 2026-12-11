---
title: "The Error Message Is the Interface"
date: 2024-11-13
draft: false
featured: false
summary: "Most engineers meet your platform only when something fails. What the failure says, and whether it says what to do next, is the product they actually use."
tags: ["Platform", "Developer Experience"]
authors: ["Mira Castellan"]
listen: "/audio/adoption-sample.wav"   # a 3-second silent sample — point this at a real recording
listenDuration: "0:03"                 # its length, "m:ss" or "h:mm:ss": the Listen button reads "(1 min)". Optional — without it the browser reads the length from the file
---

Nobody opens a platform's documentation on a good day. They meet it at twenty to five on
a Friday, when a deploy has just failed and the only thing on screen is `exit status 1`.
That screen is the interface. Everything else is the brochure.

## Write errors for the person who is already late

A useful error says three things: what happened, why it probably happened, and the next
thing to try. Most platforms ship the first and call it done, and the reader who has to
guess pays for the rest in minutes.

![Four bars falling left to right: the more an error says about what to do next, the faster a failed deploy is fixed](/img/error-recovery.svg "Illustrative, not measured: wording is the cheapest lever a platform team has.")

> An error message is the one page of documentation everybody reads, and always at the worst time.

Treat each message as a small piece of writing with a reader. Give every failure a stable
`error_code`, so it can be searched, linked and counted. A code that turns up in a hundred
support threads is a rewrite waiting to be scheduled.

---

## Make fixing messages a habit

Rewriting a message is cheap, which is exactly why it gets skipped: no roadmap has a line
for it. Make it routine instead.

1. Log every failed pipeline with its error code, and read the top five each month.
2. Put the fix in the message itself, with a link to the page that explains it.
3. Rewrite a message the first time it is asked about in chat, not the third.

None of this needs a redesign. It needs someone to read the failures as feedback.
