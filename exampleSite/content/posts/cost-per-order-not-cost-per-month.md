---
title: "Cost per Order, Not Cost per Month"
date: 2024-10-17
draft: false
featured: false
summary: "A rising cloud bill can mean a growing business. What deserves an argument is what each order costs to serve, and whether that number is drifting."
tags: ["FinOps", "Cost Efficiency"]
series: ["Field Notes"]
authors: ["Mira Castellan"]
---

A cloud bill that grew nine percent last month is either good news or bad news, and the
total can't tell you which. Finance sees the line go up. Engineering sees traffic go up.
Both are right, and neither is learning anything.

## Pick a unit the business already counts

Orders, active users, builds, gigabytes processed: use whatever the company already
reports upward. Divide each service's cost by that number and the discussion takes a
different shape. *Spend* is a fact about the past. *Unit cost* is a claim about how well the system
scales, and a claim can be argued with.

| Service | Per 1,000 orders | Trend | What moved it |
|:--|--:|:--|:--|
| Checkout API | $0.84 | Falling | Fewer cross-zone calls |
| Search | $2.10 | Rising | A reranking model went live |
| Image resizing | $0.31 | Flat | Cache hit rate held at 94% |
| Nightly exports | $5.60 | Falling | Moved onto spot capacity |

Search is the interesting row. Its total barely moved, yet each order now costs a third
more to serve than in spring. Someone chose that, and nobody priced it.

## Keep the denominator honest

Choose the unit once, write down how it is counted, and resist re-cutting it when a number
looks bad. A unit cost that only ever improves has usually been edited. The aim is not a
pretty trend line but a number engineers can reason about before they ship, so a design
review's first question becomes *what will this do to cost per order?*

Totals still matter on the invoice. Unit cost matters in the room where things get decided.
