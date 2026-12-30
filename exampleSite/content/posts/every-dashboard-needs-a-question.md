---
title: "Every Dashboard Needs a Question"
date: 2024-08-22
draft: false
featured: false
summary: "Most dashboards show what was easy to measure. Put the question in the title, and it is plain which graphs to keep and which to let go."
tags: ["Platform", "Observability"]
authors: ["Mira Castellan"]
---

Open a monitoring tool that has been running for a few years and count the dashboards, then
count the ones anybody opens. The rest were built for a launch or in the middle of an
incident, by people who have since changed teams, and nobody quite dares to delete them.

## Put the question in the title

A graph of processor load across forty machines isn't wrong. It just doesn't say what to do
when a line moves. Before you add a panel, write down the question it answers: *can customers
pay right now?* or *is the queue growing faster than we clear it?* Then make that the title.

```promql
# Can customers pay right now? The share of payments that went through, last five minutes.
sum(rate(payments_total{outcome="success"}[5m]))
  /
sum(rate(payments_total[5m]))
```

A question in the title tests everything underneath it. A panel that doesn't help to answer
it belongs on another dashboard, or on none.

## Let the unused ones go

Once a quarter, sort the list by when each was last opened. Archive whatever nobody has
looked at since the last time you did this, and say so in the team's channel. Anyone who
misses one can have it back in a minute.

> [!NOTE] Keep an incident's dashboard with the incident
> The one somebody built at three in the morning is evidence. Link it from the write-up,
> then take it off the shared list.

Aim for a list that fits on one screen. An engineer on their first night on call should be
able to read it from top to bottom and know which one to open.
