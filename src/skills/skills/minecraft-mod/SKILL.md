---
name: minecraft-mod
description: "Create or fix Minecraft mods, mainly Fabric. Use for mods, items, blocks, commands, mixins or data packs."
---

# Minecraft mod

1. Ask the project, not your memory: read `gradle.properties` and `fabric.mod.json` for the exact Minecraft, loader and mapping versions.
2. APIs change between versions. Look up names in the mappings or the decompiled sources of this version before using them.
3. Keep client code and server code apart. Anything with rendering or keys belongs on the client.
4. Prefer events and registries. Use a mixin only when there is no other way, and keep it small.
5. Add textures, models, language entries and recipes together with every new item.
6. Run `gradlew build`, read the first error, fix it, repeat. Then start the game once and check the log.
