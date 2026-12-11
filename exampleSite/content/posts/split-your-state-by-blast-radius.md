---
title: "Split Your State by Blast Radius"
date: 2024-12-16
draft: false
featured: true
summary: "One state file for the whole company is convenient until a bad apply can reach everything in it. Draw the boundaries by what can go wrong, not by what looks tidy."
tags: ["DevOps", "Infrastructure as Code"]
---

Every Terraform project starts with a single state file, and for a while that is the right
amount. One place records what exists, one lock keeps two people from colliding, one command
shows the whole world. The trouble arrives quietly: the file grows, and so does the number of
things a single mistake can touch.

## Tidy is not the same as safe

Teams usually divide their code by what looks neat, all the networking together and all the
databases together. State asks a different question. A state file is the unit of *locking*,
of *planning* and of *damage*: a stuck lock blocks everyone who shares it, a plan has to
refresh every resource inside it, and a bad apply can reach whatever lives there. So the
boundary belongs where you would want a seatbelt.

## Draw lines around what can hurt you

For each resource, ask what else falls over if this change goes wrong. Things that fail
together can stay together; things that don't get a state of their own. Usually that
comes to one state per service and environment, with the shared foundations (accounts,
networks, DNS) kept apart and changed rarely.

```hcl
# One state per blast radius: a bad apply here can only reach what lives here.
terraform {
  backend "s3" {
    bucket       = "example-org-tfstate"
    key          = "payments/production/network.tfstate"
    region       = "eu-west-1"
    use_lockfile = true
  }
}
```

Plans get faster, locks stop queueing, and a mistake finally has an edge. If
`terraform state list` would surprise the team that owns a state, the line is in the wrong
place.
