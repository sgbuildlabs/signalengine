/**
 * Newspapers, broadcasters, agencies and trade titles with an editor to answer for them. A web search also returns sites that
 * nobody signs for, so these come first. A site that is not here is not refused: it fills in when these have too little.
 */
const PRESS = new Set(`
925xtu.com 9and10news.com 9to5google.com 9to5mac.com abc.net.au abcnews.go.com abovethelaw.com adage.com adexchanger.com adweek.com afp.com afr.com ainonline.com ajc.com
al.com alabamas42.com aljazeera.com americanbanker.com aol.com apnews.com appleinsider.com arabianbusiness.com arabnews.com arstechnica.com asahi.com assemblymag.com
auto.timesofindia.com automotivedive.com autonews.com autonews.gasgoo.com aviationweek.com axios.com azcentral.com bakeryandsnacks.com baltimoresun.com bangkokpost.com
bankinfosecurity.com bankingdive.com bankingtech.com barchart.com barrons.com bbc.co.uk bbc.com beckershospitalreview.com beckerspayer.com benzinga.com beveragedaily.com
biopharmadive.com biospace.com bisnow.com bizjournals.com bleepingcomputer.com bloomberg.com bloomberglaw.com bnnbloomberg.ca bostonglobe.com breakingdefense.com
brusselstimes.com business-standard.com businessinsider.com businesskorea.co.kr businesslive.co.za businessobserverfl.com businessoffashion.com businesspost.ie
businesstimes.com.sg businesstoday.in businesswire.com caixinglobal.com calcalistech.com canada.constructconnect.com canarymedia.com capacitymedia.com caranddriver.com cbc.ca
cbsnews.com cen.acs.org cfodive.com chainstoreage.com channellife.co.nz channelnewsasia.com charlotteobserver.com chemistryworld.com chicagobusiness.com chicagotribune.com
chico.newsreview.com chinadaily.com.cn chronicle.com cincinnati.com cio.com ciodive.com cityam.com cleveland.com cnbc.com cnet.com cnn.com coindesk.com commercialobserver.com
computerweekly.com computerworld.com connectcre.com constructionbriefing.com constructiondive.com costar.com courier-journal.com courthousenews.com crainsdetroit.com
crainsnewyork.com cranehotline.com crn.com crowdfundinsider.com cstoredecisions.com ctvnews.ca cuinfosecurity.com cxtoday.com cyberscoop.com cybersecuritydive.com
dallasnews.com darkreading.com datacenterdynamics.com datacenterknowledge.com dawn.com deadline.com dealroom.co defensenews.com defenseone.com democratandchronicle.com
denverpost.com deseret.com detroitnews.com digiday.com digitimes.com dispatch.com dutchnews.nl dw.com eater.com economictimes.com economist.com edweek.org eenews.net
eetimes.com electrek.co en.antaranews.com en.edaily.co.kr en.sedaily.com en.yna.co.kr endpoints.news endpts.com energymonitor.ai engadget.com enr.com entrepreneur.com
esgdive.com esgnews.com eubusiness.com euractiv.com euronews.com fashiondive.com fastcompany.com federalnewsnetwork.com federalregister.gov fedscoop.com ffnews.com
fierce-network.com fiercebiotech.com fiercehealthcare.com fiercepharma.com financialexpress.com financialpost.com finextra.com fintechfutures.com fleetnews.co.uk
flightglobal.com foodbev.com fooddive.com foodnavigator.com footwearnews.com forbes.com fortune.com fox13news.com fox13seattle.com fox17.com foxbusiness.com foxnews.com
france24.com freep.com freightwaves.com fresnobee.com ft.com geekwire.com gizmodo.com globalnews.ca globaltimes.cn globenewswire.com globes.co.il globest.com gothamist.com
govexec.com grocerydive.com gulf-times.com gulfconstructiononline.com gulfnews.com haaretz.com handelsblatt.com hbr.org healthcaredive.com healthcareitnews.com heise.de
heraldscotland.com highereddive.com hindustantimes.com hollywoodreporter.com hospitalitynet.org hoteldive.com hotelnewsresource.com housingwire.com houstonchronicle.com
hrdive.com icis.com inc.com independent.co.uk independent.ie indianexpress.com indiatimes.com industryweek.com indystar.com infoworld.com inquirer.com inquirer.net
insideclimatenews.org insideevs.com insidehighered.com insideretail.co.nz institutionalinvestor.com insurancejournal.com investing.com investors.com irishtimes.com itpro.com
itv.com japannews.yomiuri.co.jp japantimes.co.jp joc.com jsonline.com just-auto.com just-food.com k12dive.com kansascity.com kffhealthnews.org khaleejtimes.com kiplinger.com
koreaherald.com koreajoongangdaily.joins.com koreatimes.co.kr krebsonsecurity.com latimes.com law.com law360.com legaldive.com lemonde.fr lexpress-franchise.com
lightreading.com livemint.com livenowfox.com lloydslist.com lufkindailynews.com macrumors.com mainichi.jp mainstreetdailynews.com manufacturingdive.com marketingdive.com
marketingweek.com marketwatch.com mashable.com massdevice.com masslive.com mbiz.heraldcorp.com medcitynews.com mediapost.com medicaldevice-network.com medtechdive.com
medtechintelligence.com mensjournal.com mercurynews.com mexicobusiness.news miamiherald.com militarytimes.com mining.com mk.co.kr mlex.com mlive.com modernhealthcare.com
modernretail.co moneycontrol.com moneyweb.co.za morningstar.com motortrend.com msn.com multifamilydive.com multihousingnews.com nasdaq.com nation.africa nationalpost.com
nationthailand.com nbcnews.com ndtv.com ndtvprofit.com networkworld.com news.com.au news.outsourceaccelerator.com news.sky.com news18.com news24.com newsfromthestates.com
newsobserver.com newsweek.com nextgov.com nikkei.com nj.com nltimes.nl nola.com nonprofitquarterly.org npr.org nrn.com nytimes.com nzherald.co.nz oilprice.com oregonlive.com
orlandosentinel.com packagingdive.com paymentsdive.com pbs.org pcmag.com pennlive.com pharmaceutical-technology.com philanthropy.com phocuswire.com pionline.com politico.com
politico.eu post-gazette.com ppc.land premiumtimesng.com pressgazette.co.uk prnewswire.com proactiveinvestors.com progressivegrocer.com propublica.org protocol.com ptinews.com
punchng.com pv-magazine-usa.com pv-magazine.com pymnts.com qsrmagazine.com qz.com railwayage.com rappler.com rediff.com renewablesnow.com restaurantbusinessonline.com
restaurantdive.com retail-week.com retaildive.com retailgazette.co.uk reuters.com reviewjournal.com rnz.co.nz rte.ie sacbee.com salesforceben.com sandiegouniontribune.com
scbiz.com scmp.com scotsman.com seattletimes.com securityweek.com seekingalpha.com semafor.com semiengineering.com sfchronicle.com sfgate.com sgbonline.com sifted.eu
siliconangle.com simpleflying.com sixthtone.com skift.com sltrib.com smartcitiesdive.com smh.com.au spglobal.com spiegel.de splash247.com spokesman.com
sportsbusinessjournal.com staffingindustry.com standard.co.uk startribune.com statesman.com statnews.com stltoday.com straitstimes.com stripes.com stuff.co.nz sun-sentinel.com
supermarketnews.com supplychaindive.com swissinfo.ch syracuse.com taipeitimes.com tampabay.com tech.eu techcrunch.com technode.com technologyreview.com telecompetitor.com
telecoms.com telegraph.co.uk telegraphindia.com tennessean.com texastribune.org theage.com.au theatlantic.com theaustralian.com.au thebanker.com theblock.co thecaterer.com
thecity.nyc thecrimson.com thedailybeast.com thedrive.com theedgesingapore.com theevreport.com theglobeandmail.com thegrocer.co.uk theguardian.com thehackernews.com
thehill.com thehindu.com thehindubusinessline.com theinformation.com thejakartapost.com thelec.net theloadstar.com thelocal.com themuse.com thenationalnews.com thenews.com.pk
thenextweb.com thepaypers.com theprint.in therealdeal.com therecord.media theregister.com thestar.com thestar.com.my thestreet.com thetimes.co.uk thetimes.com theverge.com
thisdaylive.com thisismoney.co.uk thv11.com time.com timeshighereducation.com timesofisrael.com tomshardware.com tradingview.com travelweekly.com trendingtopics.eu
triblive.com truckingdive.com ttnews.com usatoday.com usnews.com utilitydive.com variety.com venturebeat.com vnexpress.net wardsauto.com washingtonpost.com wastedive.com
wfmz.com windowscentral.com winsightgrocerybusiness.com wired.com wsj.com wwd.com yahoo.com zawya.com zdnet.com
`.trim().split(/\s+/));

/** Is there somebody to answer for what this address says: the press, a public body, or the organisation itself? */
export function isAnswerable(url: string, name: string): boolean {
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  const labels = host.split('.');
  if (labels.some((_, i) => i < labels.length - 1 && PRESS.has(labels.slice(i).join('.')))) return true;
  if (/\.(?:gov|mil|edu|int)(?:\.[a-z]{2})?$|\.(?:gc|europa)\.(?:ca|eu)$|\.ac\.[a-z]{2}$/.test(host)) return true;
  // "news.samsung.com" is Samsung. "toyotareport.com" is not Toyota.
  const own = name.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
  const site = labels.slice(0, -1);
  return own.length > 1 && (site.at(-1) === own || labels.at(-1) === own);
}
