"""
Resumable Antigravity `run_workflow` script to upgrade all remaining temporary `.png`
card illustrations to Tide-Crab-tier 32-bit dark-fantasy pixel art (`.jpg`).

Usage from Antigravity:
  run_workflow(
      ScriptPath="/workspaces/Card-battler/scripts/ai-art-workflow.py",
      Description="Resume Tide-Crab-tier 32-bit AI pixel art upgrade for remaining cards",
  )

Behavior:
- Automatically skips any card that already has `public/assets/cards/<id>.jpg`.
- Runs in parallel batches of 6 and stops gracefully if HTTP 429 quota is hit.
- Copies each generated image to `public/assets/cards/<id>.jpg`, removes old `.png`,
  and updates `src/data/cards.json` to point to the new `.jpg`.
"""

import json
import os
import re
import shutil

STYLE = (
    "Generate a square 1:1 ultra-crisp 32-bit dark-fantasy pixel art card illustration "
    "(exact style of high-craft 32-bit RPG pixel art like Sea of Stars, Blasphemous, and Tide Crab in water_001.jpg: "
    "bold centered heroic subject filling the frame, luminous glowing elemental runes and rim highlights, "
    "dramatic dynamic environment with crashing waves/flames/mist/sparks, crisp pixel clusters and fine dithering, "
    "thick dark pixel outlines, ZERO text, ZERO letters, ZERO numbers, ZERO card frame or border). "
    "After generating the image, return the exact absolute path of the saved image file."
)

# Ordered by deck priority: Zeldo -> Pocket-Critters -> Brickjago -> Dimension C-138 -> Elementals
ITEMS = [
    # Chronicles of Zeldo (Light) — remaining 10
    ("zl_004", "Quirky eccentric mapmaker ('Tingle-Dingle Mapman') wearing a bright-green jumpsuit with red underpants over it, floating from a giant red balloon over a fantasy village while clutching glowing rolled treasure maps."),
    ("zl_005", "Friendly hulking rocky mountain giant ('Boulder-Rolling Bro') with boulder-plated back, grinning jaw, and heavy stone fists braced as a stalwart defender in a glowing volcanic cavern."),
    ("zl_006", "Heroic crimson shark-like aquatic prince ('Fish-Prince Sid') in gilded royal armor flashing a confident sparkling grin while wielding a gleaming sapphire trident beside cascading waterfalls."),
    ("zl_007", "Noble fantasy princess ('Princess Zeldo') with braided golden hair, royal violet-and-gold gown, and tiara channeling a radiant golden bow of light inside a sunlit castle hall."),
    ("zl_009", "Colossal monstrous boar-demon warlord ('Ganon-Dork, Pig King') clad in ornate dark-iron and gold armor wielding dual glowing crimson-and-gold greatblades amidst dark lightning in a gothic castle."),
    ("zl_010", "Legendary gleaming azure-hilted sacred broadsword ('Master-ish Blade') embedded in an ancient mossy stone pedestal bathed in a dramatic shaft of golden sunlight inside a sacred grove."),
    ("zl_011", "Dynamic action shot of a terracotta clay pot exploding mid-air ('Clay Pot Smash') into flying ceramic shards, glittering green and blue gemstones, and golden sparks inside a cozy medieval cottage."),
    ("zl_012", "Blazing circular 360-degree golden-cyan sword-energy whirlwind ('Spin-Attack Whirl') slicing through tall bushes and glowing runes in a dramatic top-angled action blast."),
    ("zl_013", "Ornate corked glass mason jar ('Bottled Fairy Jar') glowing warmly on a dungeon stone table with a radiant pink-and-gold winged fairy fluttering inside amidst sparkling healing motes."),
    ("zl_014", "Three sacred gleaming golden equilateral triangles arranged in a pyramid ('Golden Triangle Crest') levitating above a dark stone altar radiating divine golden beams and celestial sparkles."),

    # Pocket-Critters (Nature) — 14
    ("pk_001", "Fierce adorable yellow electric mouse monster ('Zappy-Chu') with black-tipped pointed ears, glowing red cheeks, and a jagged lightning-bolt tail leaping through tall emerald grass surrounded by crackling yellow thunderbolts."),
    ("pk_002", "Sturdy teal reptilian plant monster ('Onion-Saur') with dark green spots and a giant blooming emerald bulb on its back bracing defensively amidst glowing vines in a sunlit meadow."),
    ("pk_003", "Cool blue armored water-turtle monster ('Squirt-Turtle') wearing sharp black triangular sunglasses, riding a surging splash of sparkling water in a sunny forest pond."),
    ("pk_004", "Mischievous round pink puffball singer monster ('Jiggly-Balloony') with huge sparkling teal eyes holding a glowing green microphone while floating musical notes swirl in a starry clearing."),
    ("pk_005", "Sly cream-furred alley cat monster ('Meow-Payday') with a gleaming gold coin amulet on its forehead leaping forward with glowing slashing claws and showering gold coins."),
    ("pk_006", "Comical wide-eyed golden duck monster ('Psy-Quack') clutching its head with both webbed hands as dazzling neon-cyan psychic rings and glowing ripples erupt from its forehead."),
    ("pk_007", "Colossal sleepy teal-and-cream bear giant ('Snore-Lump') snoozing peacefully across a mossy forest bridge while glowing healing leaves and golden sparkles drift around its massive belly."),
    ("pk_008", "Mighty orange winged fire-dragon monster ('Char-Lizard King') with teal wing membranes and a blazing flame on its tail roaring fiercely atop a rocky sunlit cliff."),
    ("pk_009", "Spooky round spiky-backed purple shadow-ghost monster ('Geng-Grin') with glowing crimson eyes and a wide mischievous toothy grin emerging from dark violet mist in a moonlit forest."),
    ("pk_010", "Sleek imposing silver-and-violet psychic humanoid feline monster ('Mew-Too-Strong') levitating inside a ruined glowing laboratory with crackling purple and cyan psychic energy spheres in both hands."),
    ("pk_011", "Dramatic dynamic action shot of a gleaming red-and-white metallic capture orb ('Capture Sphere Toss') hurtling through the air leaving a blazing golden starburst trail across tall grass."),
    ("pk_012", "Luminous sky-blue crystalline wrapped magic candy ('Rare Sugar Cube') floating above a glowing emerald forest pedestal surrounded by ascending golden level-up sparkles and light beams."),
    ("pk_013", "Colossal blinding golden-and-orange energy laser beam ('Hyper-Beam Sweep') tearing horizontally across a rocky forest battlefield with explosive shockwave rings and flying sparks."),
    ("pk_014", "Ornate glowing pink-and-gold fantasy healing bell shrine ('Nurse Bell Station') inlaid with a radiant emerald cross, emitting warm golden chimes and soothing green healing sparkles."),

    # Brickjago (Ninja) — remaining 13
    ("nj_002", "Stoic black-hooded toy-brick minifigure earth ninja ('Cole-Train, Boulder-Brick') with gold shoulder armor planting a massive glowing golden war-scythe into cracked stone tiles inside a torchlit dojo."),
    ("nj_003", "Energetic cobalt-blue hooded toy-brick minifigure lightning ninja ('Jay-Zapped, Chatter-Brick') swinging crackling golden lightning nunchucks amidst bright blue electric arcs in a rooftop storm."),
    ("nj_004", "Calm snow-white hooded toy-brick minifigure titanium robot ninja ('Zane-Bot, Frost-Droid') with glowing icy-blue optic eyes throwing spinning crystalline frost shurikens in a moonlit snow dojo."),
    ("nj_005", "Fierce crimson-and-gold armored toy-brick minifigure samurai warrior ('Nya-Wave, Samurai-X') wearing a horned golden samurai kabuto helmet standing guard before an ornate wooden temple gate."),
    ("nj_006", "Heroic emerald-green hooded toy-brick minifigure master ninja ('Loyd, The Jade Chosen') leaping dynamically while channeling swirling jade-green and gold dragon energy from both hands in an ancient temple."),
    ("nj_007", "Menacing four-armed obsidian-black toy-brick minifigure dark samurai warlord ('Lord Garma-Done') wearing a horned dragon bone helmet and glowing red eyes wielding four gleaming blades amidst crimson lightning."),
    ("nj_008", "Sinister sleek purple serpent-king toy-brick minifigure ('Pythor the Noodle-King') with a long coiled scaly tail, glowing crimson eyes, and wicked fangs lurking in a shadowy ancient ruin."),
    ("nj_009", "Majestic brick-built gleaming golden eastern dragon ('Golden Spin-Dragon') with glowing cyan eyes and articulated golden armor plates soaring through fiery sunset clouds above a pagoda."),
    ("nj_010", "Massive blazing crimson-and-gold martial arts energy tornado ('Spin-Fu Tornado!') tearing across a wooden dojo floor surrounded by flying golden sparks, embers, and swirling wind rings."),
    ("nj_011", "Ornate gleaming golden dragon-hilted katana ('Sword of Blazing Gold') hovering over a dark stone shrine radiating intense golden flames and brilliant light sparks."),
    ("nj_012", "Three razor-sharp gleaming golden four-pointed ninja stars ('Shuriken Flurry') spinning rapidly through dark twilight air with blazing fiery-gold motion trails."),
    ("nj_013", "Ornate antique golden Asian teapot ('Sensei's Magic Kettle') resting on a wooden monastery table pouring luminous emerald-and-gold magical healing steam and glowing leaves."),
    ("nj_014", "Epic flying wooden dragon-prow Asian pirate airship ('Flying Pirate Barge') with billowing crimson sails and blazing blue turbo thrusters soaring through sunset clouds."),

    # Dimension C-138 (Tech) — 14
    ("rm_001", "Nervous curly-haired teenage boy in a yellow t-shirt ('Nervous Morthy') sweating bullets while holding up a glowing blue sci-fi energy riot shield in front of a swirling lime-green garage portal."),
    ("rm_002", "Manic bright-blue tall lanky helpful sci-fi goblin ('Mr. Do-Stuff') with a tiny tuft of orange hair and wide eager grin bursting enthusiastically out of a glowing futuristic blue box with a red button."),
    ("rm_003", "Hilarious fierce sentient bumpy green pickle ('Gherkin Rickard') with a cyan unibrow, furious toothy grin, and makeshift scrap-metal mechanical exo-suit arms leaping into action in a gritty sewer lab."),
    ("rm_004", "Wild shaggy orange alley-cat alien gremlin ('Squatty Cat') with huge manic yellow eyes and jagged teeth pouncing forward surrounded by crackling orange sci-fi sparks."),
    ("rm_005", "Stoic heroic brown-feathered winged alien warrior ('Avian-Dude') in red chest armor and avian helm soaring in a dramatic alien twilight sky firing glowing energy feathers."),
    ("rm_006", "Comically spooky dream-stalker monster ('Scary Larry') in a red-and-green striped sweater and battered fedora slashing glowing steel-clawed gloves amidst eerie purple boiler-room steam."),
    ("rm_007", "Gigantic brooding floating stone alien head ('Floating Space Melon') hovering majestically in deep cosmic purple space amidst swirling neon nebulae and glowing cyan beams."),
    ("rm_008", "Adorable fluffy white little terrier dog wearing a glowing cyan sci-fi visor ('Mecha-Pug Sniffles') piloting a towering heavily-armored titanium mech-walker with glowing reactor core."),
    ("rm_009", "Sleek white futuristic sci-fi raygun with a glowing lime-green fluid dome ('Swirl Portal Gun') blasting a dazzling swirling neon-green interdimensional portal rift across a dark garage."),
    ("rm_010", "Spiky alien glowing purple-and-lime mega-fruit ('Mega-Fruit Juice') hovering over a bubbling glass lab beaker overflowing with radiant neon-green power serum and electric sparks."),
    ("rm_011", "Huge industrial steel cauldron filled with bubbling radioactive neon-green faux acid ('Vat of Faux Acid') with comically floating clean white plastic skull and toxic green mist."),
    ("rm_012", "Bizarre surreal gleaming pink fleshy sci-fi household gadget ('Plumbus Deluxe') displayed like a sacred relic on a dark velvet pedestal bathed in dramatic golden light and sparkles."),
    ("rm_013", "Futuristic armored sci-fi car battery cube ('Microverse Battery') with a transparent glass core revealing a glowing miniature blue-and-green planet crackling with golden lightning arcs inside."),
    ("rm_014", "Dramatic sci-fi tribunal of three silhouetted spiky-cyan-haired mad-scientist grandpas in white lab coats ('Council of Rickards') standing atop a glowing green portal dais with gleaming sci-fi tech."),

    # Water — 11
    ("water_002", "Hooded agile ice-archer marksman ('Frost Sniper') clad in sapphire frost-cloak aiming a crystalline ice longbow loaded with a glowing frost arrow inside an icicle cavern."),
    ("water_003", "Towering surging luminescent ocean tidal wave ('Tidal Wave') curling dramatically with foaming cyan crests and glowing sea-spray crashing across dark dungeon stones."),
    ("water_004", "Swift luminous electric-blue water-and-lightning elemental sprite ('Storm Sprite') darting dynamically through rain and glowing cyan thunderbolts over dark stormy seas."),
    ("water_005", "Towering sea-armored stone-and-coral colossus defender ('Coral Guardian') studded with glowing pink reef coral antlers and carrying an aquatic barnacle shield."),
    ("water_006", "Colossal terrifying deep-sea leviathan squid ('Abyssal Kraken') with glowing golden eyes and massive armored tentacles erupting from a swirling midnight whirlpool."),
    ("water_007", "Jagged gleaming crystalline ice spear ('Frostbite Bolt') rocketing dynamically through a swirling dark-blue blizzard surrounded by razor frost shards."),
    ("water_008", "Radiant translucent pressurized bubble-water armor barrier ('Rippling Shell') swirling protectively around a glowing azure pearl amidst glistening water droplets."),
    ("water_009", "Serene hooded aquatic sea-seer oracle ('Tide Oracle') gazing into a levitating glowing water sphere ringed with starry constellations inside a flooded temple."),
    ("water_010", "Ornate silver-and-sapphire crystalline ice diadem crown ('Glacier Crown') resting on frosted marble radiating soothing pale-cyan healing frost mist."),
    ("water_011", "Agile armored aquatic corsair warrior ('Riptide Raider') surfing dynamically forward atop a glowing aqua wave crest wielding twin curved water-cutlasses."),
    ("water_012", "Massive serpentine deep-ocean armored sea dragon ('Maelstrom Leviathan') coiled around an abyssal whirlpool firing a pressurized cyan hydro-lance from its jaws."),

    # Nature — 12
    ("nature_001", "Hulking mossy forest treant golem guardian ('Briar Golem') woven from ancient gnarled oak trunks, thorny bramble vines, and glowing emerald runes standing firm in a dark forest."),
    ("nature_002", "Colossal ancient mossy oak tree giant ('Oak Behemoth') with towering antlered branches and glowing amber eyes swinging a massive rune-carved boulder fist through a forest clearing."),
    ("nature_003", "Charming glowing emerald forest seedling spirit ('Spring Sprout') with blooming golden-tipped lotus petals on its head radiating warm healing leaves in a sunbeam-lit glade."),
    ("nature_004", "Ornate antique gold-and-emerald mossy forest pendant amulet ('Mossy Amulet') draped in glowing vines resting on an ancient tree stump radiating warm green restorative light."),
    ("nature_005", "Surging spiral of thick glowing emerald vines, gnarled bark armor, and luminous golden leaves ('Wild Growth') coiling upward in an enchanted woodland spell."),
    ("nature_006", "Stealthy hooded emerald forest ranger ('Thorn Archer') perched on a mossy tree bough drawing a glowing thorny living-wood bow with a barbed emerald arrow."),
    ("nature_007", "Radiant blooming golden-and-emerald sacred forest lotus ('Sunpetal Blessing') bathed in shafts of warm golden sunlight showering healing pollen and sparkling emerald motes."),
    ("nature_008", "Fierce adorable mossy forest bear cub ('Moss Cub') with leafy mane and glowing emerald eyes crouched ready to pounce in a sunlit ancient woodland."),
    ("nature_009", "Swift predatory forest vine-beast ('Vine Lasher') with whipping glowing emerald thorn-tendrils lunging forward out of misty jungle foliage."),
    ("nature_010", "Vicious erupting snare of glowing razor-sharp thorny bramble roots ('Bramble Trap') bursting explosively from cracked dungeon stone with glowing green sparks."),
    ("nature_011", "Noble towering antlered emerald woodland guardian knight ('Canopy Warden') clad in living bark plate armor holding a glowing leafy tower shield in a sacred grove."),
    ("nature_012", "Swirling billowing cloud of luminescent emerald-and-gold enchanted forest spores ('Spore Storm') sweeping dynamically across dark mossy ruins."),

    # Fire — 7
    ("fire_006", "Fierce volcanic magma wolf ('Pyro Hound') with blazing fiery mane, glowing lava cracks across obsidian fur, and molten claws leaping out of volcanic smoke and flying sparks."),
    ("fire_007", "Cataclysmic barrage of glowing molten obsidian meteors ('Meteor Barrage') streaking diagonally down across an ash-choked crimson sky slamming into volcanic stone with fiery shockwaves."),
    ("fire_008", "Majestic armored crimson-and-gold fire dragon ('Inferno Drake') with spread burning wings roaring a cone of white-hot flames atop a glowing magma spire."),
    ("fire_009", "Hooded fiery cultist acolyte ('Flame Acolyte') in charred crimson-gold robes conjuring a dancing ember orb in a torchlit obsidian sanctuary."),
    ("fire_010", "Colossal heavily-armored obsidian lava golem guardian ('Molten Bulwark') holding a towering cracked basalt tower shield streaked with glowing orange magma veins."),
    ("fire_011", "Blazing enchanted battle-axe and gauntlets ('Blazing Fury') engulfed in raging golden-orange dragonfire radiating intense power rings in a dark forge."),
    ("fire_012", "Concentrated searing spear of molten volcanic magma ('Volcanic Surge') erupting explosively through cracked iron armor with white-hot sparks."),

    # Shadow — 11
    ("shadow_002", "Mischievous shadowy bat-winged dark imp ('Gloom Imp') with glowing magenta eyes and violet shadow claws darting swiftly out of dark midnight mist."),
    ("shadow_003", "Grim obsidian-armored skeletal crypt guardian ('Crypt Sentry') holding a cracked violet rune-etched tower shield in a torchlit underground catacomb."),
    ("shadow_004", "Sleek cloaked nocturnal shadow wraith ('Nightwing Shade') with tattered raven-feather wings throwing glowing magenta phantom daggers from cathedral rafters."),
    ("shadow_005", "Enigmatic veiled shadow sorceress ('Hex Weaver') holding open a levitating cursed purple grimoire radiating swirling violet runes and spectral whispers."),
    ("shadow_006", "Imposing winged black obsidian cathedral gargoyle ('Obsidian Gargoyle') with glowing amethyst cracks and fierce stone claws guarding a moonlit gothic parapet."),
    ("shadow_007", "Terrifying towering spectral shadow reaper ('Abyssal Reaper') in tattered midnight robes swinging a colossal glowing magenta-and-violet crescent scythe through dark smoke."),
    ("shadow_008", "Agile masked shadow-blade assassin ('Phantom Assassin') dissolving into swirling purple smoke while lunging forward with twin glowing amethyst daggers."),
    ("shadow_009", "Piercing needle-sharp lance of crackling dark-violet void lightning ('Void Bolt') tearing through starless midnight space with magenta sparks."),
    ("shadow_010", "Swirling dark-purple spectral gauntlets and cursed crimson-violet flames ('Dark Empowerment') surging upward with intense forbidden arcane power."),
    ("shadow_011", "Sweeping crescent shockwave of midnight eclipse twilight energy ('Eclipse Wave') ringed in glowing magenta fire rolling across cracked gothic tiles."),
    ("shadow_012", "Ornate gothic silver-and-obsidian cursed goblet ('Cursed Chalice') brimming with bubbling glowing violet shadow-flame on a dark stone altar."),

    # Tech — 2
    ("tech_004", "Heavy brass-and-iron steampunk defensive tesla coil turret ('Tesla Turret') mounted on a fortified stone pedestal crackling with bright cyan-and-gold arcs of electricity."),
    ("tech_005", "Ornate glowing hexagonal hard-light brass-and-sapphire energy shield core ('Aegis Core') hovering above a steampunk gear pedestal projecting a radiant golden barrier."),
]

SCHEMA = {
    "type": "object",
    "properties": {
        "saved_path": {"type": "string"},
    },
    "required": ["saved_path"],
}

pending = [
    item
    for item in ITEMS
    if not os.path.exists(os.path.join(WORKSPACES[0], "public", "assets", "cards", f"{item[0]}.jpg"))
]
log(f"Found {len(pending)} remaining cards to upgrade to Tide-Crab-tier .jpg art.")

async def generate_one(item):
    asset_id, desc = item
    prompt = f"{STYLE}\n\nSubject ({asset_id}): {desc}"
    try:
        res = await agent(
            prompt,
            schema=SCHEMA,
            type_name="image-generator",
            role=f"Art: {asset_id}",
        )
        raw_path = res.get("saved_path", "") if isinstance(res, dict) else str(res)
        return {"id": asset_id, "path": raw_path, "ok": True}
    except Exception as exc:
        return {"id": asset_id, "error": str(exc), "ok": False}

saved_count = 0
quota_hit = False
BATCH = 6

for idx in range(0, len(pending), BATCH):
    if quota_hit:
        break
    chunk = pending[idx : idx + BATCH]
    phase(f"Batch {idx // BATCH + 1} ({chunk[0][0]}..{chunk[-1][0]})")
    batch_res = await parallel(chunk, generate_one)
    batch_saved = 0
    for r in batch_res:
        if r["ok"]:
            src = r["path"]
            if "429" in src or "RESOURCE_EXHAUSTED" in src or "quota" in src.lower():
                log(f"QUOTA HIT on {r['id']}: {src}")
                quota_hit = True
                continue
            if not os.path.exists(src):
                m = re.search(r"(/[^\s`'\"\)]+\.(?:jpg|jpeg|png))", src)
                if m:
                    src = m.group(1)
            if os.path.exists(src):
                dest = os.path.join(WORKSPACES[0], "public", "assets", "cards", f"{r['id']}.jpg")
                shutil.copyfile(src, dest)
                old_png = os.path.join(WORKSPACES[0], "public", "assets", "cards", f"{r['id']}.png")
                if os.path.exists(old_png):
                    os.remove(old_png)
                log(f"SAVED cards/{r['id']}.jpg")
                saved_count += 1
                batch_saved += 1
            else:
                log(f"MISSING FILE for {r['id']}: {src}")
        else:
            log(f"FAILED {r['id']}: {r.get('error')}")
    if batch_saved == 0:
        log("Zero images saved in this batch — stopping early to avoid burning retries while quota is exhausted.")
        quota_hit = True

# Sync src/data/cards.json paths to .jpg for every newly upgraded card
cards_path = os.path.join(WORKSPACES[0], "src", "data", "cards.json")
with open(cards_path, "r", encoding="utf-8") as f:
    data = json.load(f)

updated = 0
for c in data["cards"]:
    jpg_rel = f"assets/cards/{c['id']}.jpg"
    if os.path.exists(os.path.join(WORKSPACES[0], "public", jpg_rel)):
        if c["art_asset"] != jpg_rel:
            c["art_asset"] = jpg_rel
            updated += 1

with open(cards_path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2)
    f.write("\n")

remaining_after = sum(1 for c in data["cards"] if c["art_asset"].endswith(".png"))
log(f"Done: +{saved_count} new Tide-Crab .jpg cards saved ({updated} cards.json paths updated). Remaining .png cards: {remaining_after}")
