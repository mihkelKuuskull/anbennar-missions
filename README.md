# Anbennar Mission Viewer

See any country's mission tree from Anbennar (or another Europa Universalis IV mod)
outside the game, with every requirement and reward written in **plain English**.

Based on [EMV](https://github.com/mati-k/EMV) by mati-k.

## Get it
**[Download the latest version from the Releases page](../../releases/latest)**: grab `anbennar-mission-viewer.exe`.
It's a single file, nothing to install. Needs Windows 10 or 11.

## Use it
1. Run the exe. It finds EU4 and Anbennar (Steam Workshop or your EU4 `mod` folder) on its own and loads them.
2. If it can't find one, or you want another mod, click **Change…** next to **EU4 folder** or **Mod folder**
   (later on they're under **Folders ▾** at the top). The mod folder is the one with `missions` and `localisation` inside.

Windows may say "Windows protected your PC" the first time, because the exe isn't signed:
click **More info → Run anyway**.

## Screenshots
Hover a mission to see what it needs:

![Requirements tooltip](img/requirement-example.png)

Click a mission to pin its description, requirements and rewards:

![Mission details panel](img/details-example.png)

Click a province, area, region or other place named in the panel to see it lit up on the map.

**Conquest map** in the country header shows every province the country's missions want it to take, and the ones where only
some are needed (any 15 of a region).
![Conquest map](img/conquest-map.png)

The country header shows its race, the magic schools its missions ask for, and whether it uses artificery:

![Country header](img/chips.png)


It is possible to see what the mission reward looks like if it's an event. 

![Event](img/event.png)
![Event details](img/eventdetails.png)
---
Want to change the code? See [DEVELOPMENT.md](DEVELOPMENT.md).
