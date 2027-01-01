/**
 * openvibe-shared/names — names that are dealt, drawn and yours (item 124, 12-31).
 *
 * A name is two words: how it is, then what it is (VelvetComet, SleepyLantern). The second word is a figure, the first
 * its colour, material and motion, so the name alone is enough to draw its picture (name-art.js). A site brings words of
 * its own and so does the moment (night, a season, New Year's Eve): `deal` gives one name from the site, one from the
 * moment and one from anywhere. A name somebody wants but cannot have is joined with a word (`near`), never a digit.
 *
 * The server hands in the random seed and the taken names (held names included). The browser reads and draws names;
 * it never deals one. Works in Node and in the browser; no dependency.
 *
 *   const names = require('openvibe-shared/names');
 *   names.deal({ site: 'live', at: Date.now(), seed: crypto.randomUUID(), taken: held })
 *   // → [{ name: 'SpotlitBeacon', words: ['Spotlit', 'Beacon'], from: 'site', family: 'live' }, …]
 *   names.near('alex', taken) // → ['AcousticAlex', 'AlexAurora', 'AntAlex']
 *   names.read('velvetcomet') // → { name: 'VelvetComet', first: { word, family, colour, material, motion }, second: { … } }
 *
 * Words: 3 to 8 letters, plain English, easy to say and to spell after hearing them once. None is about a person's
 * body, looks, sex, origin, faith or politics, drugs or weapons; no brands, no names of people. test/names.test.js
 * checks every pair joined and lower-case against the username rules and openvibe-sdk/front-page's word filter.
 */
(function (root) {
    'use strict';
    const COLOURS = ['coral', 'amber', 'gold', 'lime', 'mint', 'teal', 'sky', 'blue', 'indigo', 'violet', 'plum', 'rose', 'silver', 'pearl'];
    const MATERIALS = ['glass', 'silk', 'paper', 'metal', 'glow', 'wood', 'stone', 'water', 'cloud', 'ice', 'ember', 'velvet', 'chalk', 'neon', 'clay', 'moss', 'star'];
    const MOTIONS = ['drift', 'spin', 'pulse', 'sway', 'twinkle', 'bounce', 'flicker', 'float', 'wave', 'glide', 'hop', 'breathe', 'wobble'];

    // First words, by family: Word colour material motion.
    const FIRST_TEXT = `
any: Velvet plum velvet sway, Brave coral ember hop, Gentle rose silk sway, Happy gold paper bounce, Quiet silver stone breathe,
 Clever teal metal spin, Curious sky glass hop, Lucky lime paper spin, Merry coral paper bounce, Nimble mint silk glide,
 Jolly amber clay bounce, Cosmic violet star drift, Swift sky metal glide, Fuzzy amber velvet breathe, Fluffy pearl cloud float,
 Shiny silver metal twinkle, Bold coral clay pulse, Bubbly rose glass float, Cheery gold paper bounce, Chipper lime wood hop,
 Eager coral paper hop, Fancy plum silk twinkle, Giddy rose paper spin, Glossy blue glass twinkle, Humble amber clay breathe,
 Keen teal metal pulse, Kind rose silk breathe, Lively lime paper bounce, Loyal blue stone breathe, Lofty sky cloud float,
 Mighty indigo stone pulse, Plucky coral wood hop, Quirky lime paper wobble, Rapid sky metal glide, Silky pearl silk sway,
 Tidy mint paper breathe, Trusty blue wood breathe, Vivid coral neon pulse, Witty teal paper wobble, Zany lime neon wobble,
 Zippy lime neon glide, Mossy mint moss sway, Dapper plum velvet sway, Grand gold stone pulse, Little silver paper hop,
 Tiny pearl glass twinkle, Plush plum velvet breathe, Wobbly lime clay wobble, Crystal sky glass twinkle, Paper pearl paper sway,
 Copper amber metal twinkle, Silver silver metal twinkle, Marble pearl stone breathe, Satin rose silk sway, Cotton pearl cloud float,
 Indigo indigo silk drift, Violet violet glass twinkle, Scarlet coral silk flicker, Azure sky water wave, Emerald mint glass twinkle,
 Cobalt blue metal pulse, Opal pearl glass twinkle, Coral coral stone sway, Steady blue stone breathe, Sunny gold glow spin,
 Magic violet star twinkle, Mellow amber velvet sway, Nifty lime metal hop, Wise indigo stone breathe, Daring coral ember hop,
 Silly lime paper wobble, Wacky lime neon wobble, Playful coral paper bounce, Radiant gold glow pulse, Breezy mint cloud sway,
 Gleaming silver metal twinkle, Hopeful rose cloud float, Joyful gold paper bounce, Patient blue stone breathe, Spry lime wood hop,
 Sturdy amber wood breathe, Sunlit gold glow breathe, Tender rose silk breathe, Thrifty mint paper hop, Velvety plum velvet sway, Wooden amber wood sway, Zesty lime glass bounce, Amiable rose clay sway,
 Candid sky glass breathe, Dazzling gold glow twinkle, Elegant plum silk sway, Fearless coral ember pulse, Glad gold paper hop,
 Hardy amber stone breathe, Honest blue wood breathe, Jaunty coral paper bounce, Lilac violet silk sway, Lucid sky glass glide,
 Mindful teal stone breathe, Peppy coral paper bounce, Proper silver paper breathe, Rustic amber wood sway, Serene sky water wave,
 Smooth pearl silk glide, Snappy coral metal hop, Spirited coral ember flicker, Stellar gold star twinkle,
 Subtle silver silk drift, Tranquil teal water wave, Upbeat lime neon bounce, Vibrant coral neon pulse, Wavy sky water wave,
 Lazy plum cloud breathe, Shy rose cloud breathe, Gusty sky cloud sway, Peaceful sky water wave, Glassy sky glass glide,
 Sleek silver metal glide, Spiffy lime paper hop, Snazzy violet neon bounce, Dizzy lime paper spin, Bumpy amber clay bounce,
 Sparky gold star flicker, Cuddly rose velvet breathe, Comfy amber velvet breathe
night: Lunar indigo glow drift, Moonlit silver glow float, Starlit gold star twinkle, Midnight indigo velvet drift,
 Sleepy indigo cloud breathe, Dreamy violet cloud drift, Hushed indigo velvet breathe, Twinkly gold star twinkle,
 Inky indigo water drift, Nightly violet star float, Dusky plum velvet drift
morning: Early gold paper hop, Dewy mint water sway, Golden gold glow pulse, Fresh mint glass glide, Bright gold glow pulse,
 Rosy rose cloud breathe, Chirpy lime paper hop, Brisk mint ice glide, Awake gold glow bounce
evening: Amber amber glow breathe, Glowing amber ember pulse, Cozy amber velvet breathe, Lamplit amber glow flicker,
 Warm coral ember breathe, Drowsy plum cloud breathe, Restful indigo velvet breathe, Dimmed plum glow flicker
winter: Frosty sky ice twinkle, Snowy pearl ice float, Icy sky ice glide, Wintry sky ice drift, Chilly sky ice wobble,
 Polar pearl ice glide, Snug amber velvet breathe, Toasty amber ember breathe, Fleecy pearl cloud breathe
spring: Leafy lime moss sway, Blooming rose silk sway, Budding lime moss hop, Springy lime clay bounce,
 Verdant mint moss sway, Fragrant rose silk drift, Growing lime moss breathe
summer: Sandy amber stone drift, Salty sky water wave, Tropical coral silk sway, Balmy amber cloud float, Hazy amber cloud drift, Seaside sky water wave
autumn: Rusty amber metal wobble, Crunchy amber paper hop, Windy sky cloud sway, Russet coral paper sway,
 Harvest gold paper sway, Woodland amber wood sway
rain: Rainy sky water drift, Misty pearl cloud drift, Stormy indigo cloud flicker, Cloudy silver cloud drift, Splashy sky water bounce,
 Foggy pearl cloud drift, Drizzly sky water drift, Thundery indigo cloud flicker
newyear: Sparkly gold star twinkle, Fizzy coral glass bounce, Glittery gold star twinkle, Festive coral paper bounce,
 Shimmery violet silk twinkle, Cheering gold paper bounce
live: Spotlit gold glow flicker, Electric violet neon flicker, Onstage coral neon pulse, Tuned teal metal pulse, Beaming gold glow pulse
music: Jazzy plum neon bounce, Groovy violet neon wobble, Tuneful teal paper sway, Humming amber metal pulse, Acoustic amber wood sway,
 Lyrical rose silk sway
games: Retro coral neon flicker, Bouncy lime clay bounce, Speedy sky metal glide, Glitchy violet neon flicker
food: Tangy lime glass bounce, Sugary rose paper twinkle, Minty mint ice glide, Crispy amber paper hop, Sweet rose clay breathe,
 Buttery gold velvet breathe, Peppery coral ember flicker, Lemony gold glass bounce
chat: Chatty teal paper bounce, Friendly rose paper sway, Cheerful gold paper bounce
blog: Wordy teal paper sway, Inked indigo paper sway
design: Painted coral paper sway, Pastel rose chalk breathe, Chalky pearl chalk breathe, Striped silver paper wave
codes: Digital teal neon flicker, Robotic blue metal spin, Cyber violet neon flicker, Wired teal metal pulse
fun: Bouncing lime clay bounce`;

    // Second words, by family: Word figure.
    const SECOND_TEXT = `
any: Otter seal, Panda bear, Koala bear, Sloth bear, Llama sheep, Alpaca sheep, Pelican bird, Heron bird, Swan bird, Goose bird,
 Tiger cat, Lion cat, Lynx cat, Kitten cat, Leopard cat, Wolf fox, Coyote fox, Moose deer, Fawn deer, Bison bear, Yak bear,
 Pony horse, Zebra horse, Unicorn horse, Turtle turtle, Lizard lizard, Gecko lizard, Iguana lizard, Dragon lizard,
 Octopus octopus, Squid octopus, Seahorse fish, Beetle bee, Ladybug bee, Ant bee, Finch bird, Wren bird, Magpie bird, Raven bird,
 Crow bird, Hawk bird, Falcon bird, Condor bird, Dodo bird, Teapot cup, Mug cup, Vase cup, Jar cup, Basket cup, Bell bell, Clock clock, Button gem, Pebble gem, Gem gem, Jewel gem, Topaz gem, Nugget gem, Planet planet, Nova star,
 Pulsar star, Cosmos planet, Breeze cloud, River wave, Brook wave, Creek wave, Canyon peak, Summit peak, Ridge peak, Volcano peak,
 Valley peak, Dune peak, Grove tree, Forest tree, Willow tree, Aspen tree, Cedar tree, Birch tree, Oak tree, Pine tree,
 Bonsai tree, Cactus cactus, Fern leaf, Moss leaf, Orchid flower, Bloom flower, Ivy leaf, Bamboo tree, Flame flame,
 Spark spark, Flare spark, Beam lamp, Torch flame, Aurora rainbow, Raft boat, Ferry boat, Blimp balloon, Glider kite,
 Mouse mouse, Hamster mouse, Gerbil mouse, Hedgehog mouse, Puffin bird, Dolphin whale, Orca whale, Whale whale, Seal seal,
 Walrus seal, Goldfish fish, Minnow fish, Salmon fish, Trout fish, Marlin fish, Tuna fish, Robin bird, Sparrow bird,
 Bear bear, Fox fox, Cat cat, Rabbit rabbit, Hare rabbit, Deer deer, Owl owl, Bee bee, Snail snail, Frog frog, Moth moth, Penguin penguin, Fish fish, Bird bird, Rocket rocket, Kite kite, Boat boat, Anchor anchor, Compass compass,
 Feather feather, Mushroom mushroom, Acorn acorn, Cup cup, Book book, Bubble bubble, Island island, Wheel wheel, Cube cube,
 Prism gem, Star star, Cloud cloud, Leaf leaf, Flower flower, Tree tree, Sprout sprout, Peak peak, Shell shell, Lamp lamp,
 Balloon balloon, Drum drum, Note note, Tower tower, Robot robot, Gear gear, Pencil pencil,
 Palette palette, House house, Umbrella umbrella, Rainbow rainbow, Flake flake, Camera camera, Guitar guitar, Horn horn,
 Disc disc, Chip chip, Badge badge, Cookie cookie, Fruit fruit, Sheep sheep, Horse horse
night: Comet comet, Lantern lantern, Moon moon, Nebula cloud, Meteor comet, Orbit planet, Badger bear, Raccoon fox,
 Moonbeam moon, Firefly bee, Starling bird
morning: Lark bird, Sunrise sun, Dewdrop drop, Rooster bird, Daisy flower, Sunbeam sun, Bluebird bird
evening: Ember flame, Candle flame, Sunset sun, Cricket bee, Nook house, Cabin house, Dusk moon, Glowworm bee
winter: Mitten feather, Icicle drop, Igloo house, Pinecone acorn, Yeti bear, Sled boat, Cocoa cup, Frost flake, Glacier peak,
 Elk deer, Reindeer deer, Snowball bubble, Scarf feather
spring: Tulip flower, Blossom flower, Seedling sprout, Lamb sheep, Clover leaf, Daffodil flower, Petal flower, Meadow leaf, Catkin leaf, Duckling bird
summer: Seashell shell, Lagoon wave, Wave wave, Lemonade cup, Starfish star, Flamingo bird, Coconut fruit, Parasol umbrella,
 Sandbar island, Sun sun
autumn: Maple leaf, Pumpkin fruit, Pear fruit, Fig fruit, Walnut acorn, Cocoon moth, Hazelnut acorn
rain: Puddle drop, Raindrop drop, Drizzle drop, Thunder cloud, Newt frog, Tadpole fish, Storm cloud, Pond wave,
 Drop drop, Toad frog
newyear: Sparkler spark, Confetti spark, Firework spark, Fanfare horn, Glitter spark, Streamer kite
live: Signal tower, Beacon tower, Antenna tower, Encore note, Studio house, Channel wave, Airwave wave, Radio tower, Stage lamp,
 Mic mic
music: Echo bell, Tempo note, Chord note, Melody note, Banjo guitar, Cello guitar, Fiddle guitar, Harp guitar, Flute horn,
 Tuba horn, Trumpet horn, Bugle horn, Cymbal drum, Lyric note, Ballad note, Bongo drum, Vinyl disc, Record disc, Jukebox disc,
 Kazoo horn, Ukulele guitar
games: Pixel pixel, Portal portal, Arcade pixel, Combo spark, Dice cube, Token gem, Puzzle cube, Castle tower, Pinball bubble, Domino cube,
 Joystick pad, Maze portal
food: Pepper fruit, Plum fruit, Mango fruit, Lemon fruit, Olive fruit, Basil leaf, Radish fruit, Turnip fruit, Waffle cookie,
 Noodle cup, Biscuit cookie, Pretzel cookie, Dumpling cookie, Sorbet cup, Truffle mushroom, Crumble cookie, Bagel cookie, Papaya fruit, Berry fruit, Sesame sprout, Sprinkle spark, Cupcake cookie, Pudding cup, Saffron flower,
 Nutmeg acorn, Teacup cup, Honey drop, Tofu cube, Onion fruit, Carrot fruit, Tomato fruit, Lime fruit
chat: Parrot bird, Pigeon bird, Toucan bird, Chirp bird, Chatter bubble
blog: Quill feather, Journal book, Inkwell cup, Scroll book, Story book, Fable book, Sonnet book, Notebook book, Chapter book,
 Poem book
design: Brush pencil, Crayon pencil, Canvas palette, Easel palette, Sketch pencil, Doodle pencil, Stencil pencil, Mosaic cube,
 Origami bird, Ribbon kite
cam: Lens camera, Shutter camera, Tripod camera, Snapshot camera, Flash spark
tours: Sail boat, Sailboat boat, Voyage boat, Atlas book, Kayak boat, Canoe boat, Globe planet, Map compass, Seagull bird
codes: Rover robot, Cog gear, Byte pixel, Circuit chip, Widget gear, Gizmo robot, Module cube, Sprocket gear, Bitmap pixel, Bolt spark
quest: Trophy cup, Medal badge, Banner kite, Laurel leaf, Emblem badge, Riddle cube, Clue key
wiki: Almanac book, Library house, Archive book, Bulletin book
fun: Yoyo wheel, Pinwheel wheel, Carousel wheel, Jigsaw cube, Giggle bubble, Whistle horn, Rattle drum, Sticker badge`;

    // Sites about private things (sign-in, mail, money, files, logs and reports) bring no words of their own.
    const PRIVATE = ['network', 'mail', 'billing', 'locker', 'zone', 'report', 'events', 'exchange', 'trade', 'tips', 'vip',
        'casino', 'coupons', 'deals', 'inventory', 'vision', 'host', 'space', 'domains', 'actor', 'connect', 'computer', 'run'];
    // A site id → the family it brings (Live's cam words are Cam's, Play's are Games').
    const SITE = { live: 'live', openre: 'live', music: 'music', games: 'games', play: 'games', food: 'food', chat: 'chat',
        blog: 'blog', publishing: 'blog', design: 'design', studio: 'design', cam: 'cam', tours: 'tours', surf: 'tours',
        codes: 'codes', git: 'codes', bot: 'codes', quest: 'quest', wiki: 'wiki', news: 'wiki', fun: 'fun', meme: 'fun',
        community: 'fun' };
    const MOMENTS = ['newyear', 'night', 'morning', 'evening', 'winter', 'spring', 'summer', 'autumn', 'rain'];

    function hash(s) {
        let h = 2166136261;
        for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
        return h >>> 0;
    }
    function random(seed) { // mulberry32 over the seed's hash: the same seed deals the same names everywhere
        let a = hash(String(seed));
        return () => {
            a = (a + 0x6D2B79F5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }
    function table(text, parse) {
        const list = [];
        for (const block of text.trim().split(/\n(?=[a-z]+:)/)) {
            const [family, rest] = [block.slice(0, block.indexOf(':')), block.slice(block.indexOf(':') + 1)];
            for (const item of rest.split(',')) {
                const [word, ...art] = item.trim().split(/\s+/);
                list.push(Object.freeze({ word, family, ...parse(art, word) }));
            }
        }
        return Object.freeze(list);
    }
    const FIRST = table(FIRST_TEXT, ([colour, material, motion]) => ({ colour, material, motion }));
    const SECOND = table(SECOND_TEXT, ([figure], w) => ({ figure, detail: hash(w.toLowerCase()) % 8 }));
    const FIGURES = Object.freeze([...new Set(SECOND.map((s) => s.figure))]);
    const index = (list) => new Map(list.map((w) => [w.word.toLowerCase(), w]));
    const FIRST_BY = index(FIRST), SECOND_BY = index(SECOND);
    const families = (list) => list.reduce((m, w) => ((m[w.family] = m[w.family] || []).push(w), m), {});
    const FIRST_IN = families(FIRST), SECOND_IN = families(SECOND);

    /** The moment's families at a time (ms, Date or ISO) seen `offset` minutes east of UTC: New Year, time of day, season, rain. */
    function moments(at, offset = 0) {
        const d = new Date(new Date(at ?? Date.now()).getTime() + (Number(offset) || 0) * 60000);
        if (Number.isNaN(d.getTime())) return [];
        const month = d.getUTCMonth(), day = d.getUTCDate(), hour = d.getUTCHours(), out = [];
        if ((month === 11 && day === 31) || (month === 0 && day === 1)) out.push('newyear');
        if (hour >= 22 || hour < 5) out.push('night');
        else if (hour < 11) out.push('morning');
        else if (hour >= 17) out.push('evening');
        out.push(['winter', 'spring', 'summer', 'autumn'][Math.floor(((month + 1) % 12) / 3)]);
        if ([3, 9, 10].includes(month)) out.push('rain');
        return out;
    }
    function takenTest(taken) {
        if (typeof taken === 'function') return (n) => !!taken(n.toLowerCase());
        const set = new Set([...(taken || [])].map((n) => String(n).toLowerCase()));
        return (n) => set.has(n.toLowerCase());
    }
    const pick = (list, r) => list[Math.floor(r() * list.length)];

    /** Names to choose from: one from the site's words, one from the moment's, one from anywhere, none of them taken. */
    function deal({ site, at, seed, count = 3, taken, offset } = {}) {
        if (!(typeof seed === 'string' && seed.length >= 8) && !Number.isSafeInteger(seed)) throw new TypeError('names.deal: the server hands in a seed');
        const r = random(seed), isTaken = takenTest(taken), used = new Set(), out = [];
        const siteFamily = typeof site === 'string' && !PRIVATE.includes(site) ? SITE[site] : undefined;
        const now = moments(at, offset), n = Math.max(0, Math.min(Math.floor(Number(count)) || 0, 12));
        const plan = [['site', siteFamily], ['moment', now[0] === 'newyear' ? 'newyear' : pick(now, r)]];
        while (plan.length < n) plan.push(['any', undefined]);
        for (const [from, family] of plan.slice(0, n)) {
            const card = draw(r, family, used, isTaken) || draw(r, undefined, used, isTaken);
            if (!card) continue;
            used.add(card.words[0]).add(card.words[1]);
            out.push({ ...card, from: card.family ? from : 'any' });
        }
        return out;
    }
    function draw(r, family, used, isTaken) {
        const ownFirst = family && FIRST_IN[family] || [], ownSecond = family && SECOND_IN[family] || [];
        if (family && !ownFirst.length && !ownSecond.length) return null;
        for (let tries = 0; tries < 40; tries++) {
            // A family with both kinds of words brings the figure two times in three; the other word comes from anywhere.
            const second = ownSecond.length && (!ownFirst.length || r() < 0.67);
            const a = family && !second ? pick(ownFirst, r) : pick(FIRST, r);
            const b = family && second ? pick(ownSecond, r) : pick(SECOND, r);
            const name = a.word + b.word;
            if (used.has(a.word) || used.has(b.word) || name.length > 16 || isTaken(name)) continue;
            return { name, words: [a.word, b.word], family: family || null };
        }
        return null;
    }

    /** Up to three names joined with a word that fits (the same first letter first), never a digit. */
    // A username is at most 24 letters (usernames.js), so a wanted name can be as long as 24 less the shortest word.
    const NAME_MAX = 24, WANTED_MAX = NAME_MAX - Math.min(...FIRST.concat(SECOND).map((w) => w.word.length));
    function near(wanted, taken) {
        if (typeof wanted !== 'string' || wanted.length > WANTED_MAX || !/^[A-Za-z0-9_]{3,}$/.test(wanted)) return [];
        const own = wanted[0].toUpperCase() + wanted.slice(1), isTaken = takenTest(taken), r = random('near:' + wanted.toLowerCase());
        const shuffle = (list) => { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
        // Each shape walks its own words in a dealt order: VelvetAlex, AlexComet, CometAlex. A word that does not fit (too
        // long, taken) moves that shape on to its next word and the turn to the next shape; the words with the same first
        // letter go first, and only when none of those is left does the pool widen to every word.
        const shapes = [[FIRST, (w) => w + own], [SECOND, (w) => own + w], [SECOND, (w) => w + own]];
        const out = [], seen = new Set(), used = new Set();
        for (const same of [true, false]) {
            const queues = shapes.map(([list, join]) => ({ join, words: shuffle(list.filter((w) => (w.word[0] === own[0]) === same)) }));
            for (let live = true; live && out.length < 3;) {
                live = false;
                for (const q of queues) {
                    if (out.length >= 3) break;
                    while (q.words.length) {
                        const word = q.words.shift().word, name = q.join(word), low = name.toLowerCase();
                        if (used.has(word) || name.length > NAME_MAX || seen.has(low) || isTaken(name)) continue;
                        out.push(name);
                        seen.add(low);
                        used.add(word);
                        live = true;
                        break;
                    }
                    if (q.words.length) live = true;
                }
            }
        }
        return out;
    }

    /** A name's two words and their drawing, in any case; null for a name that is not two of ours. */
    function read(name) {
        if (typeof name !== 'string' || !/^[A-Za-z]{6,16}$/.test(name)) return null;
        const low = name.toLowerCase();
        for (let i = 3; i <= low.length - 3; i++) {
            const first = FIRST_BY.get(low.slice(0, i)), second = SECOND_BY.get(low.slice(i));
            if (first && second) return { name: first.word + second.word, first, second };
        }
        return null;
    }

    const api = { deal, near, read, moments, FIRST, SECOND, FIGURES, COLOURS, MATERIALS, MOTIONS, PRIVATE: Object.freeze(PRIVATE), SITE: Object.freeze(SITE), MOMENTS: Object.freeze(MOMENTS) };
    if (root) root.OVNames = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : null);
