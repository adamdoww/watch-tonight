/**
 * Tearjerker gold set - does this movie actually make viewers cry?
 *
 * Every verdict here was reached by WEB RESEARCH under the rules in Adam's own skill
 * (~/.claude/skills/tearjerker-classifier/SKILL.md), on its STRICT threshold. None of it
 * is model inference, and that distinction is the whole point: see CLAUDE.md, section
 * "The categorisation problem", for the measurements showing a language model asked this
 * question answers from genre instead and gets it wrong in both directions.
 *
 * Produced 2026-09-03 by nine research subagents over ~200 web searches. 88 films.
 * This is the calibration set for any future work on the `cry` axis.
 *
 * verdict     YES = crying is repeatedly and unprompted part of its public reputation.
 *             NO  = it is not, even where the premise is devastating.
 *             INSUFFICIENT = public footprint too small to tell. Score these null.
 * confidence  how firm the evidence was. For ranking, map to 0-3:
 *             NO = 0, close call = 1, moderate = 2, confident = 3.
 *
 * DO NOT add rows here from a model pass. Research only - a mixed-provenance file is
 * worthless as calibration, because you can no longer tell which rows are ground truth.
 */
export type TearjerkerVerdict = {
  title: string;
  year: number;
  verdict: 'YES' | 'NO' | 'INSUFFICIENT';
  confidence: 'confident' | 'moderate' | 'close call';
  evidence: string;
};

export const TEARJERKER_VERDICTS: TearjerkerVerdict[] = [
  { title: '12th Fail', year: 2023, verdict: 'YES', confidence: 'confident', evidence: 'IMDb and Letterboxd repeatedly report tears at the interview result scene, \'waterworks flowing throughout\'.' },
  { title: 'A Family Man', year: 2016, verdict: 'YES', confidence: 'close call', evidence: 'Several viewer reviews describe real tears (\'soggy tissue\'); critics call it crassly manipulative, though Variety says tears stay dry.' },
  { title: 'A Love Song for Bobby Long', year: 2004, verdict: 'NO', confidence: 'moderate', evidence: 'Two searches yield one IMDb \'I did (cry)\' and generic \'moved\'; no crying pattern in available discussion.' },
  { title: 'A Star Is Born', year: 2018, verdict: 'YES', confidence: 'confident', evidence: 'Theatre-wide sniffling, walking out sobbing, critics crying uncontrollably; multiple independent accounts.' },
  { title: 'A.I. Artificial Intelligence', year: 2001, verdict: 'YES', confidence: 'confident', evidence: 'Dedicated Tear Jerker page; leads IndieWire\'s saddest-movies list; reviewers note being knowingly manipulated yet moved to tears.' },
  { title: 'All Quiet on the Western Front', year: 2022, verdict: 'YES', confidence: 'moderate', evidence: 'Letterboxd \'bawling my eyes out\' at the crater scene; a critic openly wept there; ranked #2 saddest war movies.' },
  { title: 'Anora', year: 2024, verdict: 'NO', confidence: 'moderate', evidence: 'Only \'devastating\'/\'heartbreaking\' adjacent language; absent from Letterboxd crying lists; the single tear is Ani\'s, not the audience\'s.' },
  { title: 'Bank of Dave', year: 2023, verdict: 'NO', confidence: 'moderate', evidence: 'Two searches return only \'heartwarming\', \'feel-good\', \'pulled heartstrings\'; no crying reports despite a wide Netflix audience.' },
  { title: 'Beasts of No Nation', year: 2015, verdict: 'NO', confidence: 'moderate', evidence: 'Letterboxd and IMDb reviews yield only \'emotionally punishing/drained\' impact language; no crying reports surfaced across four searches.' },
  { title: 'Blood & Gold', year: 2023, verdict: 'NO', confidence: 'confident', evidence: 'Top reviews uniformly describe a campy Italo-western Nazi-killing romp; no emotional or tear language anywhere.' },
  { title: 'Breath', year: 2007, verdict: 'NO', confidence: 'moderate', evidence: 'Critics describe Brechtian alienation and \'distance between screen and audience\'; one reviewer never feels moved.' },
  { title: 'Burnt', year: 2015, verdict: 'NO', confidence: 'confident', evidence: '257K Letterboxd members; top-liked reviews are all mockery (\'dry, flavourless\'), zero tear language.' },
  { title: 'Cha Cha Real Smooth', year: 2022, verdict: 'NO', confidence: 'close call', evidence: 'Letterboxd\'s strongest reports are hedged: \'almost made me cry\', \'made me tear up\'; no crying pattern.' },
  { title: 'Coach Carter', year: 2005, verdict: 'YES', confidence: 'moderate', evidence: 'FlickFilosopher: \'snuffling back tears and snot in spite of yourself\'; an IMDb reviewer reports 75 of 80 crying.' },
  { title: 'Compulsion', year: 1959, verdict: 'NO', confidence: 'close call', evidence: 'Reviewers describe it as analytical, not emotional; Welles\' closing monologue is rejected as lazily written, not wept at.' },
  { title: 'Crazy, Stupid, Love.', year: 2011, verdict: 'NO', confidence: 'moderate', evidence: 'Only scattered Letterboxd reports (\'I cried a little\'); absent from crying threads; reputation is comedy, not tears.' },
  { title: 'Crouching Tiger, Hidden Dragon', year: 2000, verdict: 'YES', confidence: 'moderate', evidence: 'Dedicated TV Tropes Tear Jerker page cites Li Mu Bai\'s death; a reviewer \'cried from their first and last kiss to the credits\'.' },
  { title: 'Dallas Buyers Club', year: 2013, verdict: 'YES', confidence: 'moderate', evidence: '\'Sobbed like a baby\', \'bawled my eyes out at Rayon\'s scene\', \'Cried at least 3 times\' across independent posts.' },
  { title: 'Dan in Real Life', year: 2007, verdict: 'NO', confidence: 'confident', evidence: 'No Tear Jerker page despite other subpages; reviews cite \'maudlin sentiment\' but report no actual tears.' },
  { title: 'Dark Blue', year: 2002, verdict: 'NO', confidence: 'moderate', evidence: 'Reviews of this wide-release thriller praise Russell\'s performance as gritty and tragic but report no tears anywhere.' },
  { title: 'Dark Eyes', year: 1987, verdict: 'NO', confidence: 'moderate', evidence: 'Italian reviews use commovente/struggente/malinconico only - emotional-adjacent vocabulary, no tear reports.' },
  { title: 'Detroit', year: 2017, verdict: 'NO', confidence: 'moderate', evidence: 'Critics report rage, terror and viewers left \'emotionally drained and numb\'; only one Ebert contributor mentions tears.' },
  { title: 'Dirty Dancing', year: 1987, verdict: 'NO', confidence: 'close call', evidence: 'Thin Tear Jerker page; only about three scattered \'cry every time at the end dance\' reports against enormous reach.' },
  { title: 'Dunkirk', year: 2017, verdict: 'NO', confidence: 'close call', evidence: 'Critics note Nolan\'s cool detachment; scattered tears but no organic cry-thread pattern.' },
  { title: 'Edward Scissorhands', year: 1990, verdict: 'YES', confidence: 'confident', evidence: 'Dedicated TV Tropes Tear Jerker page; Looper documents fans in tears at Kim\'s \'Hold me\' / \'I can\'t\'.' },
  { title: 'Elvis', year: 2022, verdict: 'NO', confidence: 'close call', evidence: 'Only one Letterboxd \'legit made me cry\' at \'If I Can Dream\'; absent from two Letterboxd crying lists.' },
  { title: 'Everybody\'s Talking About Jamie', year: 2021, verdict: 'NO', confidence: 'close call', evidence: 'Only isolated reports (\'I shed a few tears\'); \'He\'s My Boy\' is praised as moving but generates no repeated crying.' },
  { title: 'Field of Dreams', year: 1989, verdict: 'YES', confidence: 'confident', evidence: 'The \'wanna have a catch?\' finale appears unprompted in cry threads; famed as making grown men weep.' },
  { title: 'Ford v Ferrari', year: 2019, verdict: 'NO', confidence: 'close call', evidence: 'Only one Letterboxd crying report; the widely cited \'sobbing\' is Henry Ford II onscreen, not viewers; absent from crying threads.' },
  { title: 'Forrest Gump', year: 1994, verdict: 'YES', confidence: 'confident', evidence: 'Surfaces unprompted in generic \'made you cry\' threads via Jenny\'s grave; dedicated TV Tropes Tear Jerker page; NPR \'break out the hanky\'.' },
  { title: 'Fury', year: 2014, verdict: 'NO', confidence: 'confident', evidence: 'Explicit crying searches return nothing; critics call characters thin and the film unsentimental; absent from saddest-war-movie lists.' },
  { title: 'Grandma', year: 2015, verdict: 'NO', confidence: 'moderate', evidence: 'No tear reports; consistently framed as a charming, acerbic comedy rather than an emotional one.' },
  { title: 'Hacksaw Ridge', year: 2016, verdict: 'YES', confidence: 'confident', evidence: 'YouTube reaction ecosystem (\'made us cry our souls out\') plus detractors citing \'unrelenting sentimentality\', which concedes it works.' },
  { title: 'Hobson\'s Choice', year: 1954, verdict: 'NO', confidence: 'confident', evidence: 'No crying language in any review across two searches; called \'the happiest picture Lean ever made\'.' },
  { title: 'Holes', year: 2003, verdict: 'YES', confidence: 'moderate', evidence: 'Long TV Tropes Tear Jerker page; \'When they shot Sam i cried\'; \'At the very end I CRIED\'.' },
  { title: 'House of Flying Daggers', year: 2004, verdict: 'NO', confidence: 'close call', evidence: 'No TV Tropes Tear Jerker page; Douban mocks the repeatedly-reviving death; said to lack Crouching Tiger\'s emotional heights.' },
  { title: 'Interstellar', year: 2014, verdict: 'YES', confidence: 'confident', evidence: 'Missouri article on \'the Emotional Science Behind the Tearjerker\'; large crying-reaction ecosystem around the 23-years-of-messages scene.' },
  { title: 'Jai Bhim', year: 2021, verdict: 'YES', confidence: 'confident', evidence: 'Repeated \'left me in tears\' reviews, Beijing festival audience filmed crying, a critic attacking \'cinema of emotional blackmail\'.' },
  { title: 'Juno', year: 2007, verdict: 'NO', confidence: 'close call', evidence: 'One Letterboxd \'bawling by the end\'; Juno never surfaces organically in crying threads despite 750k ratings.' },
  { title: 'La La Land', year: 2016, verdict: 'YES', confidence: 'confident', evidence: '\'Never wailed and sobbed harder at a movie\'; dedicated Tear Jerker page; the epilogue is the named trigger.' },
  { title: 'Land of Mine', year: 2015, verdict: 'NO', confidence: 'moderate', evidence: 'Danish and English reviews register dread and horror-movie tension; only one isolated Letterboxd crying report.' },
  { title: 'Life Is Beautiful', year: 1997, verdict: 'YES', confidence: 'confident', evidence: 'Dedicated Tear Jerker page; Guido\'s goose-step to his death; critics\' manipulation complaints concede it works.' },
  { title: 'Logan', year: 2017, verdict: 'YES', confidence: 'confident', evidence: 'Hollywood Reporter on Laura\'s \'Daddy\' death scene: \'many moviegoers did the same\'; huge crying reaction-mashup ecosystem.' },
  { title: 'Merantau', year: 2009, verdict: 'INSUFFICIENT', confidence: 'moderate', evidence: 'English and Indonesian coverage report no tears; reviewers only call it \'more emotional than you\'d expect\'.' },
  { title: 'Mickybo and Me', year: 2005, verdict: 'INSUFFICIENT', confidence: 'moderate', evidence: 'Only one Letterboxd review surfaces; tiny Northern Irish film with almost no public reaction to read.' },
  { title: 'Million Dollar Baby', year: 2004, verdict: 'YES', confidence: 'confident', evidence: 'Multiple independent \'SOBBED\' reports; a thread titled \'Why do I cry so much when I watch Million Dollar Baby\'.' },
  { title: 'Miracle on 34th Street', year: 1947, verdict: 'YES', confidence: 'moderate', evidence: 'Repeated unprompted \'makes me cry every time\' about Kris speaking Dutch to the orphan girl.' },
  { title: 'Mirage', year: 2018, verdict: 'NO', confidence: 'moderate', evidence: 'Spanish coverage (SensaCine, FilmAffinity) and English reviews discuss twists and timelines only; no crying reports found.' },
  { title: 'Mosul', year: 2019, verdict: 'NO', confidence: 'moderate', evidence: 'Reviews call it \'wrenching and draining\' but no Letterboxd or press crying reports surfaced.' },
  { title: 'Moulin Rouge!', year: 2001, verdict: 'YES', confidence: 'confident', evidence: 'Dedicated TV Tropes Tear Jerker page; IMDb user review titled \'I Cried\'; Satine\'s death after \'Come What May\'.' },
  { title: 'Mrs. Doubtfire', year: 1993, verdict: 'YES', confidence: 'confident', evidence: 'Huge TV Tropes Tear Jerker page; \'the speech at the end made me cry like a baby\'; \'I sobbed\'.' },
  { title: 'Munich', year: 2005, verdict: 'NO', confidence: 'confident', evidence: 'Critics call it \'entirely devoid of sentimentality\', \'curiously detached and not particularly moving\', at \'a fixed emotional distance\'.' },
  { title: 'My Skinny Sister', year: 2015, verdict: 'INSUFFICIENT', confidence: 'moderate', evidence: 'Swedish critics praise emotional authenticity but report no tears; arthouse footprint too small for absence to mean anything.' },
  { title: 'Nappily Ever After', year: 2018, verdict: 'NO', confidence: 'moderate', evidence: 'Discourse is representation and cheering; no crying reports across Letterboxd, theGrio or Black Twitter coverage.' },
  { title: 'Ocean Waves', year: 1993, verdict: 'NO', confidence: 'moderate', evidence: 'Reaction is nostalgia and bittersweet sighs; only one \'tears falling\' report despite substantial Ghibli discussion.' },
  { title: 'Only Yesterday', year: 1991, verdict: 'YES', confidence: 'moderate', evidence: 'Reviews report sobbing \'tears of joy over closing credits\'; dedicated TV Tropes Tear Jerker page.' },
  { title: 'Remember the Titans', year: 2000, verdict: 'YES', confidence: 'confident', evidence: 'Dedicated TV Tropes Tear Jerker page; Gerry\'s paralysis hospital scene; a detractor concedes it is \'shamelessly manipulative\'.' },
  { title: 'Rurouni Kenshin: The Beginning', year: 2021, verdict: 'NO', confidence: 'close call', evidence: 'Japanese reviews on eiga.com stress moving tragedy, not tears; one manga reader expected to cry and was disappointed.' },
  { title: 'Shot Caller', year: 2017, verdict: 'NO', confidence: 'moderate', evidence: 'Letterboxd and IMDb describe it as bleak, chilling, \'a small pang\'; no tears reported in any review found.' },
  { title: 'Silver Linings Playbook', year: 2012, verdict: 'NO', confidence: 'close call', evidence: 'No Tear Jerker page; reviewers say \'almost made me cry\' and \'so close to crying\'; reports scattered.' },
  { title: 'Special Forces', year: 2011, verdict: 'NO', confidence: 'moderate', evidence: 'AlloCine 3.3/5 from 3,876 spectators shows no crying reports; critics say it \'wallows in melodrama\'.' },
  { title: 'The Art of Racing in the Rain', year: 2019, verdict: 'YES', confidence: 'confident', evidence: 'Variety headlined \'Will Leave You in Tears\' and reported premiere audience sobbing early; reviews call it a tear-jerker.' },
  { title: 'The Best Exotic Marigold Hotel', year: 2012, verdict: 'NO', confidence: 'moderate', evidence: 'No Tear Jerker page despite five other subpages; the few tear reports concern the novel or the sequel.' },
  { title: 'The Boy in the Striped Pyjamas', year: 2008, verdict: 'YES', confidence: 'confident', evidence: 'Surfaces unprompted in saddest-ending threads; school screenings reported in tears; reviews advise tissues.' },
  { title: 'The Bridges of Madison County', year: 1995, verdict: 'YES', confidence: 'confident', evidence: '\'Wept so hysterically that I left the theatre, couldn\'t find my car\'; the truck-door renunciation is its trigger.' },
  { title: 'The Cranes Are Flying', year: 1957, verdict: 'YES', confidence: 'moderate', evidence: 'Mosfilm\'s 1957 screening moved most professionals to tears; Romm wept throughout; Letterboxd \'in tears\' at the wedding vision.' },
  { title: 'The Curious Case of Benjamin Button', year: 2008, verdict: 'YES', confidence: 'confident', evidence: 'Appears unprompted on \'movies that made me cry like a baby\' lists; \'I sobbed and sobbed towards the end\'.' },
  { title: 'The Flowers of War', year: 2011, verdict: 'YES', confidence: 'confident', evidence: 'Detractors call it a \'florid, melodramatic tear-jerker\' of \'undeniable emotional impact\'; IMDb viewers report crying.' },
  { title: 'The Guernsey Literary & Potato Peel Pie Society', year: 2018, verdict: 'YES', confidence: 'moderate', evidence: 'Viewer accounts \'I cried and cried\'; critics call it a tearjerker, advise Kleenex.' },
  { title: 'The Hurt Locker', year: 2008, verdict: 'NO', confidence: 'confident', evidence: 'Critics call it unsentimental, \'rather than being a tearjerker\'; James is \'remarkably opaque\'.' },
  { title: 'The Last Seduction', year: 1994, verdict: 'NO', confidence: 'confident', evidence: 'Ebert and others describe a cold, dryly funny noir where \'evil is darn fun\'; no crying evidence anywhere.' },
  { title: 'The Long Good Friday', year: 1980, verdict: 'NO', confidence: 'confident', evidence: 'Fans praise Hoskins\' wordless final close-up as acting rather than tears; no TV Tropes Tear Jerker entry exists.' },
  { title: 'The Martian', year: 2015, verdict: 'NO', confidence: 'confident', evidence: 'Reception is cheering and applause — \'feel-good crowd-pleaser\'; a reviewer wanted to stand and cheer, not cry.' },
  { title: 'The Muppet Christmas Carol', year: 1992, verdict: 'YES', confidence: 'confident', evidence: 'Tear Jerker page: multiple tropers \'never not cried\' at Kermit\'s voice breaking on Tiny Tim\'s name.' },
  { title: 'The Nile Hilton Incident', year: 2017, verdict: 'NO', confidence: 'moderate', evidence: 'A cynical Chinatown-like noir of corruption; no tear reports across a 15K-member footprint.' },
  { title: 'The Outpost', year: 2020, verdict: 'NO', confidence: 'moderate', evidence: 'Tears found are in-film, the director\'s \'Everybody Cries\' song, and veteran Ty Carter\'s own testimony — all disqualified.' },
  { title: 'The Power of the Dog', year: 2021, verdict: 'NO', confidence: 'confident', evidence: 'No Tear Jerker page despite Best Picture reach; critics cite deliberate \'emotional distance\' and an underwhelming ending.' },
  { title: 'The Shadow in My Eye', year: 2021, verdict: 'YES', confidence: 'confident', evidence: 'Danish critics: \'only cement-filled tear ducts stay dry\'; one could not remember crying so much in a cinema.' },
  { title: 'The Shape of Water', year: 2017, verdict: 'NO', confidence: 'moderate', evidence: 'No crying reports in two searches; viewers describe \'leaving the cinema smiling and happy\'; absent from Letterboxd crying lists.' },
  { title: 'The Town', year: 2010, verdict: 'NO', confidence: 'confident', evidence: '2,000-fan Letterboxd reviews discuss heists and Heat comparisons; zero crying mentions, Jem\'s death never surfaces in tearjerker threads.' },
  { title: 'The White Crow', year: 2018, verdict: 'NO', confidence: 'confident', evidence: 'Top reviews call it \'profoundly boring\', \'flat and even cold\' with an unsympathetic lead; no crying reports.' },
  { title: 'The Winslow Boy', year: 1948, verdict: 'INSUFFICIENT', confidence: 'moderate', evidence: 'Only 4 Letterboxd fans and no crying reports; Variety\'s 1947 review predicted \'a sure tearjerker\' but the footprint is too small.' },
  { title: 'The Zookeeper\'s Wife', year: 2017, verdict: 'YES', confidence: 'moderate', evidence: 'TV Tropes Tear Jerker entries plus IMDb reviewers \'I did cry seven times\' and \'bring lots of tissues\'.' },
  { title: 'To the Bone', year: 2017, verdict: 'YES', confidence: 'close call', evidence: 'IMDb and Quora viewers volunteer \'sobbed my way through the entire film\' and crying at the ending on repeat watches.' },
  { title: 'Tomboy', year: 2011, verdict: 'YES', confidence: 'moderate', evidence: '\'I cried and cried and cried for the final thirty minutes\'; the dinner scene brings \'happy tears\'.' },
  { title: 'Troop Zero', year: 2019, verdict: 'YES', confidence: 'moderate', evidence: 'Variety notes viewers \'unexpectedly choked up\' at the Bowie finale; multiple critics report crying.' },
  { title: 'Valentin', year: 2002, verdict: 'INSUFFICIENT', confidence: 'close call', evidence: 'Tiny public footprint; Variety stresses it \'never becomes maudlin\'; only one IMDb reviewer predicts tears.' },
  { title: 'War for the Planet of the Apes', year: 2017, verdict: 'YES', confidence: 'confident', evidence: 'Large dedicated TV Tropes Tear Jerker page; Caesar\'s death and Maurice\'s \'Son will know who was father\' draw crying reports.' },
];
