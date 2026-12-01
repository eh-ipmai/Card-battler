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
import subprocess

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

    # New Parody Deck Mage Portraits — 3
    ("mages", "space_skirmish_mage", "Heroic dramatic bust portrait of a menacing obsidian-armored galactic dark knight mage ('Dark Invader') in a sweeping black cape and gleaming dark-iron horned visor helmet holding a blazing crimson plasma sword amidst starlight and violet nebulae."),
    ("mages", "plumber_mage", "Heroic dramatic bust portrait of a cheerful mustachioed red-cap fantasy plumber mage ('Marv, Red-Cap Plumber') in royal-blue overalls and crimson cap conjuring a crackling golden-orange bouncing fireball inside a castle courtyard."),
    ("mages", "ring_fellowship_mage", "Heroic dramatic bust portrait of a wise silver-bearded grey wizard mage ('Grandalf the Mildly Gray') wearing a tall pointed grey hat and weathered cloak holding a gnarled wooden staff crowned with blazing celestial white-gold light."),

    # Space Skirmish: Episode IV-ish (Shadow) — 14
    ("sw_001", "Clumsy white-armored sci-fi space trooper ('Bucket-Helm Trooper') in glossy bucket helmet firing a wildly stray crimson laser bolt down a dark neon-lit starship corridor."),
    ("sw_002", "Plucky domed silver-and-cobalt cylindrical trash-can astromech droid ('Trash-Can Astromech') projecting a glowing cyan holographic spark amidst flickering starship control panels."),
    ("sw_003", "Towering shaggy brown-furred galactic co-pilot warrior ('Fuzzball Co-Pilot') wearing a metallic bandolier belt roaring fiercely while bracing a glowing energy crossbow in a spaceship bay."),
    ("sw_004", "Cocky galactic rogue smuggler ('Scoundrel Smuggler') in a dark vest and cream shirt firing a smoking retro plasma pistol with crimson sparks inside a neon cantina."),
    ("sw_005", "Tiny wise emerald-skinned long-eared swamp frog mystic ('Swamp Frog Master') in tattered robes levitating glowing mossy pebbles with serene green energy in a misty moonlit bog."),
    ("sw_006", "Determined young blonde moisture-farm hero ('Laser-Sword Farmboy') in tan desert tunic gripping a blazing cyan plasma broadsword beneath twin alien suns."),
    ("sw_007", "Cool battle-scarred sage-green armored sci-fi bounty hunter ('Jetpack Bounty Dude') with T-visor helmet blasting upward on twin fiery orange jetpack thrusters through asteroid smoke."),
    ("sw_008", "Towering obsidian-armored dark galactic warlord ('Dark Asthma Lord') with billowing black cape and glowing chest console brandishing a fierce crimson plasma sword in a foggy starship hall."),
    ("sw_009", "Sinister hooded wrinkled dark space sorcerer ('Wrinkle-Emperor Zap') seated before a starry viewport unleashing blinding violet-and-cyan force lightning from both outstretched hands."),
    ("sw_010", "Close-up dramatic action shot of a neon-violet overcharged plasma laser sword ('Glow-Stick Overdrive') erupting with dazzling electric arcs and magenta sparks in pitch darkness."),
    ("sw_011", "Menacing invisible telekinetic dark-violet vortex ring ('Mind-Pinch Squeeze') crushing glowing purple runic energy in mid-air with crackling magenta shockwaves."),
    ("sw_012", "Colossal metallic orbital battle sphere firing a blinding emerald superlaser beam ('Moon-Base Superlaser') diagonally across deep purple starfields with explosive energy rings."),
    ("sw_013", "Flickering translucent cyan holographic projection of a hooded galactic princess ('Hologram Distress Call') rising from a metallic deck emitter amidst glowing scanlines."),
    ("sw_014", "Ominous colossal steel-plated spherical moon-sized space fortress ('Suspiciously Round Moon') looming in deep violet space with a glowing emerald firing dish."),

    # Super Plumber Bros: Spore Kingdom (Fire) — 14
    ("mb_001", "Grumpy stout chestnut-brown walking mushroom minion ('Grumpy Walking Shroom') with thick furrowed eyebrows and tiny fangs charging furiously across brick cobblestones."),
    ("mb_002", "Tall nervous green-capped plumber sibling ('Green-Cap Nervous Bro') in blue overalls trembling courageously while holding up a glowing emerald shield in a haunted castle hall."),
    ("mb_003", "Fiery glossy red-shelled fantasy turtle ('Helmet Shell-Turtle') spinning rapidly like a blazing meteor down a brick bridge leaving trailing orange sparks."),
    ("mb_004", "Cheerful bright-green saddle-backed friendly dinosaur ('Tongue-Flick Green Dino') with big sneakers extending a playful pink tongue surrounded by sparkling speckled eggs."),
    ("mb_005", "Ferocious red white-spotted chomping carnivorous plant ('Chomp-Pipe Flesh-Plant') erupting from a shiny emerald plumbing pipe while spitting a glowing fireball."),
    ("mb_006", "Graceful royal princess ('Parasol Monarch Peach-y') in a flowing pink-and-gold gown floating gently beneath an ornate glowing parasol surrounded by warm healing hearts."),
    ("mb_007", "Fierce snapping obsidian iron sphere beast ('Chained Barking Iron-Ball') with gleaming white fangs lunging furiously at the end of a heavy glowing iron chain."),
    ("mb_008", "Colossal horned spiky-shelled fire-breathing dragon-turtle king ('Spiky Lava Turtle-King') roaring torrents of orange flame atop a crumbling lava-moat fortress bridge."),
    ("mb_009", "Radiant heroic plumber champion ('Rainbow Star Plumber') blazing with dazzling prismatic rainbow starlight and golden trails sprinting forward at supersonic speed."),
    ("mb_010", "Magical gleaming scarlet white-spotted oversized fantasy mushroom ('Mega Growth Toadstool') levitating over stone bricks radiating ascending golden power-up sparkles."),
    ("mb_011", "Luminous blazing red-orange-and-gold enchanted fire flower ('Spicy Fire-Blossom') blooming atop emerald leaves while spinning crackling fireballs orbit its petals."),
    ("mb_012", "Menacing sapphire-blue spiked winged turtle shell ('Blue Spiky Wing-Shell') streaking dynamically through fiery clouds ringed by explosive cyan shockwaves."),
    ("mb_013", "Glowing emerald-green white-spotted enchanted mushroom ('Green Extra-Life Shroom') resting on ancient brick stones radiating soothing green healing chimes and sparkles."),
    ("mb_014", "Ornate riveted gleaming golden dungeon brick cube ('Question-Mark Brick Block') levitating above fiery bricks while bursting with glowing gold coins and starlight sparks."),

    # Lord of the Bling: Second Breakfast (Light) — 14
    ("lr_001", "Brave curly-haired barefoot fantasy halfling traveler ('Barefoot Ring-Hiker') in a forest-green cloak clutching a gleaming blue-glowing short sword beneath starlit hills."),
    ("lr_002", "Stalwart loyal curly-haired halfling gardener ('Loyal Tater-Gardener') standing bravely as a defender gripping a heavy cast-iron frying pan like a shield in rocky shadowlands."),
    ("lr_003", "Wiry crouched pale cave-dwelling creature ('Sneaky Cave-Riddler') with huge glowing cyan eyes lurking beside dark cavern water while clutching a glimmering gold band."),
    ("lr_004", "Graceful golden-haired woodland elf archer ('Blonde Elf Bow-Surfer') surfing dynamically down stone steps on a gleaming shield while loosing a radiant cyan arrow."),
    ("lr_005", "Stout braided fiery-red-bearded armored dwarf warrior ('Grumpy Braided Axe-Dwarf') in horned steel helm swinging a gleaming double-bladed battle axe in a torchlit hall."),
    ("lr_006", "Noble rugged dark-haired fantasy ranger king ('Brooding Ranger Heir') in weathered cloak raising a reforged radiant silver broadsword amidst sunlit mist."),
    ("lr_007", "Towering ancient mossy walking oak tree-shepherd ('Slow-Talking Tree-Elder') with glowing amber eyes and leafy beard striding purposefully through an enchanted grove."),
    ("lr_008", "Majestic colossal golden-brown giant fantasy eagle ('Convenience Giant Eagle') with vast feathered wings banking dramatically through sunlit mountain clouds."),
    ("lr_009", "Colossal terrifying horned demon of shadow and raging fire ('Shadow-Flame Bridge Demon') with smoky wings cracking a blazing magma whip across a crumbling chasm bridge."),
    ("lr_010", "Warm glowing golden wafer biscuit wrapped neatly in fresh emerald-green elven leaves ('Elven Travel Cracker') radiating restorative woodland light and sparkles."),
    ("lr_011", "Dramatic gnarled wizard staff slamming onto a narrow stone bridge ('You Shall Not Advance!') unleashing a blinding golden-white divine shockwave dome."),
    ("lr_012", "Glowing cursed golden band tumbling dramatically into the roaring crimson lava caldera of an erupting dark volcano ('Volcano Jewelry Toss') with volcanic lightning."),
    ("lr_013", "Cozy rustic woven picnic basket overflowing with warm golden pastries, mushrooms, and sizzling breakfast treats ('Second Breakfast Basket') glowing with warm healing light."),
    ("lr_014", "Single ornate gleaming golden band ('The One Shiny Ring') levitating amidst blazing fiery runes and golden rim light over a dark obsidian pedestal."),
]

SCHEMA = {
    "type": "object",
    "properties": {
        "saved_path": {"type": "string"},
    },
    "required": ["saved_path"],
}

def normalize_item(raw):
    if len(raw) == 3:
        return raw[0], raw[1], raw[2]
    return "cards", raw[0], raw[1]

normalized = [normalize_item(item) for item in ITEMS]
pending = [
    item
    for item in normalized
    if not os.path.exists(os.path.join(WORKSPACES[0], "public", "assets", item[0], f"{item[1]}.jpg"))
]
log(f"Found {len(pending)} remaining assets to upgrade to Tide-Crab-tier .jpg art.")

async def generate_one(item):
    folder, asset_id, desc = item
    prompt = f"{STYLE}\n\nSubject ({folder}/{asset_id}): {desc}"
    try:
        res = await agent(
            prompt,
            schema=SCHEMA,
            type_name="image-generator",
            role=f"Art: {asset_id}",
        )
        raw_path = res.get("saved_path", "") if isinstance(res, dict) else str(res)
        return {"folder": folder, "id": asset_id, "path": raw_path, "ok": True}
    except Exception as exc:
        return {"folder": folder, "id": asset_id, "error": str(exc), "ok": False}

def optimize_jpg(path):
    magick = shutil.which("magick") or shutil.which("convert")
    if not magick or not os.path.exists(path):
        return
    tmp = path + ".opt.jpg"
    try:
        subprocess.run(
            [
                magick,
                path,
                "-resize",
                "512x512>",
                "-strip",
                "-interlace",
                "Plane",
                "-sampling-factor",
                "4:2:0",
                "-quality",
                "86",
                tmp,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if os.path.exists(tmp) and 0 < os.path.getsize(tmp) < os.path.getsize(path):
            os.replace(tmp, path)
        elif os.path.exists(tmp):
            os.remove(tmp)
    except Exception:
        if os.path.exists(tmp):
            os.remove(tmp)


saved_count = 0
quota_hit = False
BATCH = 6

for idx in range(0, len(pending), BATCH):
    if quota_hit:
        break
    chunk = pending[idx : idx + BATCH]
    phase(f"Batch {idx // BATCH + 1} ({chunk[0][1]}..{chunk[-1][1]})")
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
                folder = r["folder"]
                dest = os.path.join(WORKSPACES[0], "public", "assets", folder, f"{r['id']}.jpg")
                shutil.copyfile(src, dest)
                optimize_jpg(dest)
                old_png = os.path.join(WORKSPACES[0], "public", "assets", folder, f"{r['id']}.png")
                if os.path.exists(old_png):
                    os.remove(old_png)
                log(f"SAVED {folder}/{r['id']}.jpg")
                saved_count += 1
                batch_saved += 1
            else:
                log(f"MISSING FILE for {r['id']}: {src}")
        else:
            log(f"FAILED {r['id']}: {r.get('error')}")
    if batch_saved == 0:
        log("Zero images saved in this batch — stopping early to avoid burning retries while quota is exhausted.")
        quota_hit = True

# Sync src/data/cards.json paths to .jpg for every newly upgraded card & mage portrait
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

for d in data.get("starter_decks", []):
    avatar = d.get("avatar_asset", "")
    if avatar.endswith(".png"):
        jpg_rel = avatar[:-4] + ".jpg"
        if os.path.exists(os.path.join(WORKSPACES[0], "public", jpg_rel)):
            d["avatar_asset"] = jpg_rel
            updated += 1

with open(cards_path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2)
    f.write("\n")

remaining_cards = sum(1 for c in data["cards"] if c["art_asset"].endswith(".png"))
remaining_mages = sum(1 for d in data.get("starter_decks", []) if d.get("avatar_asset", "").endswith(".png"))
log(f"Done: +{saved_count} new Tide-Crab .jpg assets saved ({updated} cards.json paths updated). Remaining .png: {remaining_cards} cards, {remaining_mages} mages")
