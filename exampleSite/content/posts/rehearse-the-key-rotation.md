---
title: "Rehearse the Key Rotation Before You Need It"
date: 2024-12-02
draft: false
featured: false
summary: "The first time you rotate a credential shouldn't be the night it leaks. A rotation you've never run is a plan; one you've run twice is a habit."
tags: ["Security", "Incident Response"]
series: ["Field Notes"]
authors: ["Mira Castellan", "Devan Rao"]
---

When a credential leaks, the instructions are short: revoke it, issue a new one, redeploy
everything that used it. The last step is where the night goes. Nobody remembers which
services hold a copy, and the person who wired up the oldest one left two reorganisations ago.

## A rotation you've never run is a guess

A runbook describes the world as it was when somebody last felt careful. Keys get pasted
into a CI variable, a laptop, a one-off script; the runbook lists three places and reality
has seven. The only trustworthy inventory comes from rotating on purpose, with nothing on
fire, and watching what breaks.

> [!WARNING] Revoke last, not first
> Retiring the old key before every consumer holds the new one turns a leak into an outage.
> Let the two overlap, then retire the old one.

## Make it boring on purpose

Pick the credential nobody wants to touch and rotate it in working hours, with the on-call
engineer watching and a second person taking notes. Write down every surprise, then do it
again next quarter; the second run should find fewer. Aim for a rotation so dull that
nobody has to be brave.

{{< callout type="tip" title="Put a date on it" >}}
Give every long-lived credential an expiry. A key that expires itself is a rotation you
cannot forget to schedule.
{{< /callout >}}

A leak is a bad day either way. Whether it is also a bad week depends on practice.
