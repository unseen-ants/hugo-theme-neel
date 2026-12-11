---
title: "{{ replace .Name "-" " " | title }}"
date: {{ .Date }}
draft: true
summary: ""          # the standfirst under the title, and the excerpt in lists
tags: []             # the FIRST tag is the essay's topic; the rest are sub-groups under it
featured: false      # true → PINNED on the homepage essay list
# authors: ["Your Name"]   # byline; linked author pages need the `authors` taxonomy
# series: ["Field Notes"]  # "In this series" block; needs the `series` taxonomy
# skin: neel         # optional per-page palette override (neel | taj)
# listen: "/audio/narration.mp3"   # "Listen" player — a site path, URL, or page-bundle file
# listenDuration: "12:34"   # the recording's length, "m:ss" or "h:mm:ss" — else the browser reads it from the file
---
