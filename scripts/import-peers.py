#!/usr/bin/env python3
"""Builds data/peers.json: how fast the companies of one field grew, from the figures they file with the SEC.

Run it once a quarter, when most reports are in (late November, February, May, August; about 130 MB of downloads):

    SEC_USER_AGENT='YourApp contact@example.com' python3 scripts/import-peers.py [folder to keep the downloads in]

Sales come from the SEC's "frames" (one figure of every company for one calendar quarter), industry codes from its
Financial Statement Data Sets. The codes alone mislead (Starbucks and McDonald's differ, IBM is an office machine), so
the groups below are made by hand. Every number after a group is a company, written with its name: the script stops when
the SEC has another name for that number. Banks and insurers are left out, because their sales mean something else.
"""
import collections, csv, datetime, io, json, os, re, statistics, subprocess, sys, tempfile, time, unicodedata, zipfile

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'peers.json')
SETS = 'https://www.sec.gov/data-research/sec-markets-data/financial-statement-data-sets'
CONTRACTS = ['RevenueFromContractWithCustomerExcludingAssessedTax', 'RevenueFromContractWithCustomerIncludingAssessedTax']
# The last ones are what power and water companies call their total.
TOTALS = ['Revenues', 'RegulatedAndUnregulatedOperatingRevenue', 'RegulatedOperatingRevenue', 'RegulatedOperatingRevenueWater']
TAGS = CONTRACTS + TOTALS
# Income from contracts can be a part of all sales, or, with losses on hedges, more than all of them. "Revenues" can also be
# one small line. So a total counts as the total when it is not far below the largest figure.
WHOLE = 0.7
MIN_SALES = 50e6
MIN_OTHERS = 8
# Mergers and typing errors lie outside.
GROWTH = (-90, 300)
# A 14-week quarter against one of 13 weeks looks like growth.
MAX_DAYS_APART = 3

# id: (name, industry codes, companies added, companies removed). An added company belongs to that group alone.
GROUPS = {
    'restaurants': ('restaurant chains', '5810 5812', '1286681 Domino, 1857154 Krispy', '1704720 Cannae, 1584509 Aramark, 1618755 Restaurant, 1726173 Biglari, 935419 RCI'),
    'apparel': ('sportswear, footwear and clothing brands', '2300 2320 2330 3021 3100 3140', '106532 Weyco, 1579157 Vince, 883569 Fossil, 72573 Movado', '95574 Superior, 1696558 Jerash'),
    'clothing_stores': ('clothing store chains', '5600 5621 5651 5661', '1579298 Burlington, 1576942 Stitch, 1746618 Revolve, 1865107 a.k.a, 1780201 Lulu, 1787117 Reformation, 1687932 J.Jill', '1579157 Vince'),
    'general_retail': ('big general retailers', '5331 5311', '', ''),
    'groceries': ('grocery chains and food distributors', '5411 5140 5141', '96021 Sysco, 81061 Publix', '1859836 Yesway, 1286681 Domino'),
    'home': ('home improvement and furniture stores', '5211 5712', '916365 Tractor, 719955 Williams, 827187 Sleep, 896156 Ethan, 1821806 Leslie', '1316835 Builders'),
    'specialty_stores': ('specialty store chains', '5731 5734 5940 5944 5945', '1403568 Ulta, 701985 Bath, 1826470 Petco, 1368458 Sally, 1710155 National Vision, 1504776 Warby, 1883313 Savers, 1866757 Brilliant', '701719 Envela, 2051380 GrabAGun'),
    'car_shops': ('car dealers, parts stores and repair chains', '', '1023128 Lithia, 1019849 Penske, 1690820 Carvana, 1170010 CarMax, 350698 AutoNation, 1031203 Group 1, 1144980 Asbury, 1043509 Sonic, 1012019 Rush, 1669779 Camping, 799850 America, 1057060 MarineMax, 1772921 OneWater, 1596961 RideNow, 898173 Reilly, 866787 AutoZone, 1158449 Advance, 40987 Genuine, 1065696 LKQ, 876427 Monro, 1804745 Driven, 1378950 CarParts, 1674910 Valvoline, 1853513 Mister', ''),
    'fuel': ('fuel stations and fuel distributors', '5172 5171 5412', '1573516 Murphy, 726958 Casey, 1859836 Yesway, 1552275 Sunoco, 1005210 Suburban, 922358 Ferrellgas, 1002590 Star', '1176334 Martin'),
    'online_stores': ('online shopping, ride and delivery companies', '', '1018724 Amazon, 1065088 eBay, 1370637 Etsy, 1616707 Wayfair, 1766502 Chewy, 1834584 Coupang, 1099590 MercadoLibre, 1130713 Neighborhood, 1084869 1 800, 1573221 TheRealReal, 1484778 ThredUp, 1543151 Uber, 1759509 Lyft, 1792789 DoorDash, 1579091 Maplebear, 1857816 GigaCloud, 1811935 Pattern', ''),
    'food': ('packaged food makers', '2000 2011 2013 2015 2020 2030 2033 2040 2052 2060 2090', '16160 Cal-Maine', '910329 Medifast, 1046257 Ingredion'),
    'farming': ('crop, grain and farm supply companies', '2870', '1755672 Corteva, 1857475 Dole, 1047340 Del Monte, 1802974 Mission, 1996862 Bunge, 7084 Archer, 916540 Darling, 1046257 Ingredion, 821026 Andersons, 823277 CHS, 88121 Seaboard, 37785 FMC, 60714 LSB', ''),
    'drinks': ('makers of soft drinks, beer and spirits', '2080 2082 2086', '835011 MGP', ''),
    'household': ('household and personal care brands', '2840 2842 2844', '55785 Kimberly, 814453 Newell, 1786431 Reynolds, 1632790 Energizer, 109177 Spectrum, 916789 Helen, 105132 WD, 1180262 Herbalife, 1021561 Nu Skin, 1530979 Honest, 1295947 Prestige, 887733 Central, 1944048 Kenvue', '31462 Ecolab, 94049 Stepan'),
    'drugs_large': ('large drug makers', '', '200406 Johnson, 59478 Eli, 310158 Merck, 1551152 AbbVie, 78003 Pfizer, 14272 Bristol, 872589 Regeneron, 818686 Teva, 1792044 Viatris, 875320 Vertex, 885590 Bausch, 1555280 Zoetis, 1651308 BeOne, 1821825 Organon, 1178670 Alnylam, 1739104 Elanco, 1232524 Jazz, 1048477 BioMarin, 1585364 Perrigo, 318154 Amgen, 882095 Gilead, 875045 Biogen, 1682852 Moderna, 914475 Neurocrine, 879169 Incyte, 1082554 United Therapeutics', ''),
    'drugs_small': ('small and mid-size drug makers', '2834 2836', '', '1802768 Royalty, 1069899 Phibro, 1771706 Vireo, 944809 OPKO, 275053 Nature, 727510 Viskase, 1823239 Maravai, 1490978 Schrodinger, 1124524 Cryoport'),
    'devices': ('medical device makers', '3841 3842 3843 3844 3845 3851', '1800 Abbott, 874716 IDEXX', '66740 3M, 2046386 Medline, 66570 MSA, 1860543 Cadre, 798081 Lakeland, 914156 UFP, 1710155 National Vision, 1504776 Warby'),
    'lab_tools': ('makers of lab equipment and tests', '2835 3826', '97745 Thermo, 313616 Danaher, 842023 Bio-Techne, 730272 Repligen, 1581280 Twist, 933974 Azenta, 1823239 Maravai', '899923 Myriad'),
    'labs': ('medical testing and research service companies', '8071 8731 8734', '899923 Myriad, 1818331 GeneDx, 1965040 Fortrea, 1822479 Sotera', '1901440 UL, 1293818 Capforce, 2017526 Freenome'),
    'care': ('hospital, clinic and home care operators', '8011 8050 8051 8060 8062 8082 8090 8093', '1759655 Privia, 1845257 LifeStance, 1832511 P3, 1766400 Pennant, 1834376 InnovAge, 885978 U S Physical, 1083446 Astrana', '1773751 Hims, 1477449 Teladoc, 1930313 SBC, 948320 LifeMD, 731012 Healthcare Services, 1551306 Progyny, 1822479 Sotera, 1865782 BrightSpring, 1014739 Option'),
    'pharmacies': ('pharmacies and medical distributors', '', '927653 McKesson, 1140859 Cencora, 721371 Cardinal, 64803 CVS, 1000228 Henry, 75252 Accendra, 1802255 Guardian, 2046386 Medline, 1865782 BrightSpring, 1014739 Option', ''),
    'health_tech': ('online health and health software companies', '', '1773751 Hims, 1477449 Teladoc, 948320 LifeMD, 1516513 Doximity, 1393052 Veeva, 1412408 Phreesia, 1628908 Evolent, 1809519 GoodRx, 1673743 Hinge, 1611115 Omada, 1803901 Talkspace, 1393584 American Well, 1095565 HealthStream, 1990354 Waystar, 1636422 Health Catalyst, 1169445 TruBridge, 1551306 Progyny, 1717115 Tempus, 1793229 Claritev', ''),
    'cannabis': ('cannabis companies', '', '1756770 Curaleaf, 1795139 Green Thumb, 1754195 Trulieve, 1848416 Verano, 1778129 TerrAscend, 1731348 Tilray, 1756390 Ascend, 1656472 Cronos, 1909747 Jushi, 1771706 Vireo', ''),
    'software': ('software and cloud companies', '7372', '1327811 Workday, 1384905 RingCentral, 1013857 Pegasystems, 1288847 Five9, 1023731 8x8, 1614178 Yext, 1002638 Open Text, 1642896 Samsara, 779152 Jack Henry, 78749 Agilysys, 1086222 Akamai, 1582961 DigitalOcean, 1609711 GoDaddy, 1014473 Verisign, 1585521 Zoom, 882835 Roper, 733269 LiveRamp',
                 '1512673 Block, 712515 Electronic, 946581 Take-Two, 1315098 Roblox, 1810806 Unity, 1910139 Mobileye, 1699963 Neutron, 1856314 Clear Secure, 1651562 Coursera, 1562088 Duolingo, 1402436 SS&C, 1590955 Paycom, 1591698 Paylocity, 935036 ACI, 1786352 BILL, 1522540 Marqeta, 1728688 i3, 1639723 Navan, 1784535 Porch, 1603015 Via, 1743725 Grid, 1827090 Certara, 910638 3D, 1774675 Skillsoft, 1805651 MarketWise, 1615063 Inspired, 1823878 PLAYSTUDIOS, 1873951 Exzeo, 1861795 Definitive, 1788999 Xperi, 1866368 Clearwater, 1393052 Veeva, 1851003 Zeta'),
    'security': ('cybersecurity companies', '', '1327567 Palo, 1262039 Fortinet, 1535527 CrowdStrike, 1713683 Zscaler, 1660134 Okta, 849399 Gen Digital, 1583708 SentinelOne, 1660280 Tenable, 2030781 SailPoint, 1943896 Rubrik, 2063196 Netskope, 1361113 Varonis, 1107843 Qualys, 1560327 Rapid7, 1477333 Cloudflare', ''),
    'internet': ('internet and online advertising companies', '', '1652044 Alphabet, 1326801 Meta, 1564408 Snap, 1506293 Pinterest, 1713445 Reddit, 891103 Match, 1830043 Bumble, 1820144 Grindr, 1345016 Yelp, 1526520 Tripadvisor, 1846069 Nextdoor, 1800227 People, 1671933 Trade Desk, 1751008 AppLovin, 1840502 Taboola, 1454938 Teads, 1595974 Magnite, 1422930 PubMatic, 1819928 DoubleVerify, 1828791 Viant, 1830081 RUM, 1617640 Zillow, 1683606 Cars, 1494259 CarGurus, 1576427 Criteo, 317788 Digital Turbine, 1084048 Ziff, 1705110 Angi, 1891027 MNTN, 1538379 Ibotta, 1625278 NerdWallet, 1640428 EverQuote, 1818383 MediaAlpha, 1117297 QuinStreet', ''),
    'it_services': ('IT services and outsourcing companies', '', '1467373 Accenture, 51143 International Business, 1058290 Cognizant, 1352010 EPAM, 1688568 DXC, 1867072 Kyndryl, 746838 Unisys, 1398659 Genpact, 1297989 ExlService, 1803599 Concentrix, 1013880 TTEC, 1829864 TaskUs, 1720420 IBEX, 1677703 Conduent, 749251 Gartner, 1057379 Hackett, 1371489 Information Services, 1743725 Grid, 1810019 Rackspace, 1062579 Amdocs, 903651 Innodata, 890564 Everforth', ''),
    'gov_services': ('government services contractors', '', '1336920 Leidos, 16058 CACI, 1571123 Science Applications, 1443646 Booz, 275880 Parsons, 1357615 KBR, 2011286 Amentum, 1601548 V2X, 1362004 ICF, 1032220 Maximus, 320121 Telos, 785557 DLH', ''),
    'consulting': ('consulting and business data companies', '', '64040 S&P, 1059556 Moody, 1408198 MSCI, 1013237 FactSet, 1442145 Verisk, 33185 Equifax, 1552033 TransUnion, 814547 Fair Isaac, 1383312 Broadridge, 1402436 SS&C, 1764046 Clarivate, 1057352 CoStar, 2054696 NIQ, 1866368 Clearwater, 1289419 Morningstar, 887936 FTI, 1289848 Huron, 1053706 CRA, 851520 Exponent, 944148 CBIZ, 1669811 Donnelley, 1023313 Forrester, 1158172 comScore', ''),
    'payroll': ('payroll and staff benefits providers', '', '8670 Automatic, 723531 Paychex, 1590955 Paycom, 1591698 Paylocity, 1000753 Insperity, 937098 TriNet, 902791 Barrett, 1809104 Alight, 1210677 First Advantage, 1428336 HealthEquity', ''),
    'staffing': ('staffing and recruiting firms', '', '871763 Manpower, 315213 Robert Half, 55135 Kelly, 1142750 AMN, 768899 TrueBlue, 930420 Kforce, 1141103 Cross Country, 56679 Korn, 700841 RCM, 1084765 Resources Connection, 1627475 Upwork, 1617553 ZipRecruiter', ''),
    'payments': ('payments companies', '', '1403161 Visa, 1141391 Mastercard, 1633917 PayPal, 798354 Fiserv, 1136893 Fidelity National, 1123360 Global Payments, 1512673 Block, 1650164 Toast, 1794669 Shift4, 1175454 Corpay, 1309108 WEX, 1365135 Western Union, 1782170 Remitly, 1833835 Paysafe, 1841156 Paymentus, 1845815 Payoneer, 1653558 Priority, 1580560 Flywire, 1720592 Repay, 1559865 EVERTEC, 1683695 International Money, 896429 Cantaloupe, 1786352 BILL, 1522540 Marqeta, 935036 ACI, 1029199 Euronet, 1820953 Affirm, 1662991 Sezzle, 1728688 i3', ''),
    'chips': ('chip makers', '3674', '804328 Qualcomm', '6951 Applied Materials, 1274494 First Solar, 1852131 Next, 1275014 Ultra Clean, 1616533 Penguin, 1039065 OSI, 912093 Viavi, 1419612 SolarEdge, 1820721 Array, 56978 Kulicke, 1652535 Ichor, 1463101 Enphase, 1111928 IPG, 1039399 FormFactor, 1158114 Applied Opto, 1992243 T1, 810136 Photronics, 1831651 Shoals, 1124796 nLight, 2058873 Qnity'),
    'chip_tools': ('makers of chip-making equipment and materials', '', '6951 Applied Materials, 707549 Lam, 319201 KLA, 97210 Teradyne, 1049502 MKS, 704532 Onto, 1680062 ACM, 1113232 Axcelis, 103145 Veeco, 21535 Cohu, 1039399 FormFactor, 56978 Kulicke, 1275014 Ultra Clean, 1652535 Ichor, 810136 Photronics, 1101302 Entegris, 927003 Advanced Energy, 2058873 Qnity', ''),
    'computers': ('computer, storage and gadget makers', '3571 3572', '47217 HP, 1645590 Hewlett, 1770450 Xerox, 1032975 Logitech, 1743759 Corsair, 877212 Zebra, 1121788 Garmin, 1314727 Sonos, 1500435 GoPro, 1493761 Turtle, 1616533 Penguin', '926326 Omnicell'),
    'network_gear': ('makers of network and communications equipment', '3576 3661', '68505 Motorola, 1511737 Ubiquiti, 1517228 Vistance, 851310 Harmonic, 23197 Comtech, 1377789 Aviat, 1406666 Calix, 912093 Viavi, 1633978 Lumentum, 1708055 Ribbon, 1158114 Applied Opto, 1078075 NetScout', '1408710 Fabrinet'),
    'electronics': ('makers of electronic parts and instruments', '3672 3677 3678', '1385157 TE, 24741 Corning, 913142 Belden, 889331 Littelfuse, 103730 Vishay Inter, 1587523 Knowles, 1408710 Fabrinet, 84748 Rogers, 1477294 Sensata, 820318 Coherent, 1601046 Keysight, 780571 Itron, 864749 Trimble, 1076930 Novanta, 1039065 OSI, 866706 ESCO, 1111928 IPG', ''),
    'tech_resale': ('technology distributors and resellers', '5045', '1402057 CDW, 932696 Insight, 7536 Arrow, 8858 Avnet, 355948 Richardson', ''),
    'telecoms': ('phone, cable and internet providers', '4813', '1283699 T-Mobile, 1166691 Comcast, 1091667 Charter, 1702780 Optimum, 1632127 Cable One, 2057463 Liberty Capital, 1570585 Liberty Global, 1712184 Liberty Latin, 1415404 EchoStar, 1418819 Iridium, 1158324 Cogent, 1537054 Gogo, 797721 Viasat', '68622 Qwest, 716133 Cincinnati, 1527702 IQSTEL'),
    'entertainment': ('film, streaming, music and games companies', '7812', '1065280 Netflix, 1744489 Disney, 1437107 Warner Bros, 2041610 Skydance, 1428439 Roku, 1514991 AMC Global, 1319161 Warner Music, 1973266 TKO, 712515 Electronic Arts, 946581 Take-Two, 1315098 Roblox, 1828016 Playtika, 1810806 Unity, 1823878 PLAYSTUDIOS', '1484769 fuboTV'),
    'media': ('TV, radio, news and publishing companies', '4832 4833 2711 2731', '1951070 McGraw', '1560385 Liberty Media, 2041610 Skydance'),
    'advertising': ('advertising and marketing companies', '', '29989 Omnicom, 876883 Stagwell, 1334978 Clear Channel, 1090425 Lamar, 1579877 OUTFRONT, 1377630 National CineMedia, 1776661 Advantage, 1556739 Thryv, 1851003 Zeta, 1490281 Groupon', ''),
    'airlines': ('airlines', '4512', '', '1846084 Global Crossing'),
    'travel': ('hotel, cruise and travel companies', '', '1048286 Marriott International, 1585689 Hilton World, 1468174 Hyatt, 1046311 Choice, 1722684 Wyndham, 1361658 Travel, 1674168 Hilton Grand, 1524358 Marriott Vacations, 1559720 Airbnb, 1075531 Booking, 1324424 Expedia, 1597033 Sabre, 815097 Carnival, 884887 Royal, 1513761 Norwegian, 1512499 Lindblad, 1639723 Navan, 1820872 Global Business', ''),
    'casinos': ('casino and betting companies', '', '1300514 Las Vegas, 789570 MGM, 1590895 Caesars, 921738 PENN, 1174922 Wynn, 906553 Boyd, 1747079 Bally, 1653653 Red Rock, 911147 Century, 907242 Monarch, 891482 Full House, 1883685 DraftKings, 1635327 Flutter, 1793659 Rush Street, 20212 Churchill, 750004 Light, 1698991 Accel, 1615063 Inspired', ''),
    'venues': ('operators of gyms, parks, cinemas and events', '7830 7997', '1335258 Live Nation, 1999001 Six Flags, 1564902 United Parks, 812011 Vail, 1795250 Sphere, 1952073 Madison Square Garden Ent, 1636519 MSG Knicker, 1840572 Lucky, 884219 Pursuit, 1802156 Xponential', '1758488 OneSpaWorld'),
    'leisure_goods': ('makers of toys, sports gear and leisure vehicles', '3942 3944 3949 3716', '793952 Harley, 931015 Polaris, 14930 Brunswick, 1590976 Malibu, 1638290 MasterCraft, 1129155 Marine Products, 1424929 Fox Factory, 95029 Sturm, 1092796 Smith', ''),
    'carmakers': ('car, truck and bus makers', '3711 3713 3715', '', ''),
    'car_parts': ('makers of car parts', '3714 3011', '763744 LCI', '2134183 Platinum'),
    'freight': ('parcel, trucking and rail companies', '4011 4210 4213 4731', '1048911 FedEx, 2082247 FedEx Freight, 1166003 XPO, 1852244 GXO, 1929561 RXO, 1998768 Proficient, 934612 Burlington Northern', '78890 Brink, 1899883 FTAI'),
    'shipping': ('shipping companies', '4412', '3453 Matson, 56047 Kirby, 1679049 International Seaways, 98222 Tidewater', '1690334 SEACOR'),
    'defense': ('aerospace and defense companies', '3720 3721 3724 3728 3760', '40545 General Electric, 40533 General Dynamics, 1501585 Huntington, 1133421 Northrop, 202058 L3Harris, 1094285 Teledyne, 1833756 Leonardo, 4281 Howmet, 717605 Hexcel, 26324 Curtiss, 67887 Moog, 108312 Woodward, 1049521 Mercury, 1486957 BWX, 1181412 Space Exploration, 1069183 Axon', '773840 Honeywell'),
    'heavy_machinery': ('makers of farm, construction and heavy machinery', '3523 3531 3537 3743', '26172 Cummins, 737758 Toro, 899751 Titan International', '1005229 Columbus, 1287213 Douglas'),
    'electrical': ('makers of electrical and power equipment', '3613 3620 3621 3640', '1551182 Eaton, 1674101 Vertiv, 1996810 GE Vernova, 48898 Hubbell, 1720635 nVent, 32604 Emerson, 1024478 Rockwell, 82811 Regal, 1289308 EnerSys, 1666138 Atkore, 8947 AZZ, 80035 Preformed, 1037868 AMETEK', '1093691 Plug, 1664703 Bloom, 931148 GrafTech'),
    'machinery': ('makers of industrial machinery and tools', '3490 3530 3540 3541 3550 3560 3561 3562 3564 3569 3580 3590 3460', '773840 Honeywell, 66740 3M, 93556 Stanley, 91440 Snap, 1659166 Fortive, 1786842 Vontier, 1967680 Veralto, 2041385 Ralliant, 851205 Cognex, 1005229 Columbus, 66570 MSA, 1164863 Enpro, 892553 Chart',
                  '1551182 Eaton, 67887 Moog, 26324 Curtiss, 877212 Zebra, 82811 Regal, 1720635 nVent, 1816581 Ouster, 914122 Perma-Pipe, 6176 Ampco, 1104657 Materion, 1068148 Park, 76282 Park, 1439288 Zurn, 1834622 Hayward, 795403 Watts, 1350593 Mueller, 2101698 Elmet'),
    'building_products': ('makers of building products and materials', '2430 2400 3211 3231 3241 3272 3585 3822 3442', '1781335 Otis, 1579241 Allegion, 62996 Masco, 1370946 Owens, 790051 Carlisle, 7431 Armstrong, 1604028 Advanced Drainage, 91142 A. O. Smith, 1396009 Vulcan, 916076 Martin Marietta, 1955520 Knife, 912767 UFP, 920371 Simpson, 1439288 Zurn, 1834622 Hayward, 795403 Watts, 1350593 Mueller, 1740332 Resideo, 912562 Gibraltar, 1423221 Quanex, 883902 Cornerstone, 82020 United States Lime', '1315257 Koppers'),
    'homebuilders': ('homebuilders', '1531 2451', '920760 Lennar', '2015845 Everus'),
    'construction': ('construction and engineering firms', '1540 1600 1623 1700 1731', '2015845 Everus, 1796209 APi, 868857 AECOM, 831641 Tetra Tech, 1580905 Installed', '1357615 KBR, 80035 Preformed, 1838987 SunPower, 2065636 SOLV, 1488139 Ameresco'),
    'chemicals': ('makers of chemicals and paint', '2800 2810 2820 2821 2851 2860 2890 2891', '31462 Ecolab, 94049 Stepan, 89800 Sherwin, 1674862 Ashland, 46250 Hawkins, 81362 Quaker', '37785 FMC, 60714 LSB, 105132 WD, 717605 Hexcel, 84748 Rogers, 59255 Valhi, 1604665 Westlake Chem, 100790 Union Carbide, 1624794 CSW, 928054 Flotek, 1337298 FutureFuel, 738214 Aemetis, 1392380 Gevo, 1309402 Green Plains, 778164 Alto, 744187 REX, 1096056 Luxfer'),
    'metals': ('steel and aluminum companies', '3310 3312 3317 3334 3341 3350', '764065 Cleveland, 861884 Reliance, 1481582 Ryerson, 1104657 Materion', '4281 Howmet, 1423221 Quanex, 912562 Gibraltar, 899751 Titan, 1514705 SunCoke, 108516 Worthington'),
    'miners': ('mining companies', '1040 1220 1221', '1801368 MP Materials, 831259 Freeport, 1001838 Southern Copper, 719413 Hecla, 921638 SSR, 85535 Royal Gold', '788965 Hallador'),
    'packaging': ('packaging and paper makers', '2611 2621 2631 2650 2670 3411 3412 3221', '1748790 Amcor, 896622 AptarGroup, 1758021 Karat', '55785 Kimberly'),
    'furniture': ('furniture, flooring and appliance makers', '2510 2511 2520 2522 2273 3630 3634', '874396 Lifetime', '896156 Ethan, 827187 Sleep, 1345126 Compass'),
    'oil_producers': ('oil and gas producers', '1311', '1163165 ConocoPhillips, 1792849 HighPeak', '821483 Par Pacific, 2074176 Viper, 1789832 Hess, 1984060 Atlas, 844965 TETRA, 793306 Blue Dolphin'),
    'refiners': ('oil refiners and integrated oil companies', '', '2115436 Exxon, 93410 Chevron, 1510295 Marathon Petroleum, 1534701 Phillips, 1035002 Valero, 1534504 PBF, 1694426 Delek US, 1376139 CVR Energy, 2013745 Calumet, 1915657 HF Sinclair, 821483 Par Pacific', ''),
    'oil_services': ('oilfield service and drilling companies', '1381 1389 3533', '1984060 Atlas, 844965 TETRA', '1792849 HighPeak, 1575828 Expro Group, 2064947 WaterBridge'),
    'pipelines': ('pipeline and gas transport companies', '4922', '1070423 Plains All, 1552000 MPLX, 1022321 Genesis, 1552797 Delek Logistics, 1039684 ONEOK, 1789832 Hess, 3570 Cheniere, 2007855 Venture Global', '1504461 NGL'),
    'utilities': ('electric, gas and water utilities', '4911 4923 4924 4931 4932 4941 4991', '874761 AES', '1039684 ONEOK, 1981599 Centuri, 3570 Cheniere, 1383650 Cheniere, 2007855 Venture, 1888447 Excelerate, 1749723 New Fortress, 788965 Hallador, 1368265 Clean, 1842279 OPAL, 1826600 Montauk, 1637757 Clearway, 1603145 XPLR, 1606268 Via, 1296445 Ormat, 75488 Pacific Gas, 201533 Consumers, 1126956 Spire, 92103 Southern California, 107815 Wisconsin Electric, 1721781 AEP'),
    'clean_energy': ('solar, battery and charging companies', '', '1274494 First Solar, 1852131 Next, 1463101 Enphase, 1419612 SolarEdge, 1820721 Array, 1831651 Shoals, 1469367 Sunrun, 1868941 Fluence, 1093691 Plug, 1664703 Bloom, 1805077 Eos, 1992243 T1, 1777393 ChargePoint, 1821159 EVgo, 1838987 SunPower, 2065636 SOLV, 1488139 Ameresco, 1760689 Microvast', ''),
    'facility_services': ('waste, cleaning and facility service companies', '4953 4955', '723254 Cintas, 717954 UniFirst, 1584509 Aramark, 1967649 Vestis, 771497 ABM, 84839 Rollins, 731012 Healthcare Services, 1727263 Frontdoor, 78890 Brink, 1703056 ADT', '1450704 Vivakor, 1442236 Quest'),
    'real_estate': ('real estate brokers and services', '', '1138118 CBRE, 1037976 Jones Lang, 1628369 Cushman, 1690680 Newmark, 1563190 Compass, 1495932 AGNT, 1801169 Opendoor, 1878897 Douglas, 1578732 Marcus, 1753162 Fathom, 1825024 Offerpad, 1581091 RE/MAX', ''),
    'reits': ('real estate investment trusts', '6798 6512 6513', '1687229 Invitation, 1611547 Urban Edge, 1476150 Terreno, 1482512 Hudson, 1052752 Getty, 2027317 Curbline', '1556593 Rithm, 1662972 Blackstone, 106535 Weyerhaeuser, 1465128 Starwood, 1981792 Howard, 1070985 CoreCivic, 1090425 Lamar, 1579877 OUTFRONT, 1711929 Starwood, 52827 Rayonier, 1553079 Empire State Realty OP, 1717547 BrightSpire, 1562528 Franklin, 1498547 CIM, 1327978 Ares, 1585101 Hines, 1482430 KBS'),
    'rental': ('vehicle and equipment rental companies', '7510 7350', '1067701 United Rentals, 2083785 Sunbelt, 1693736 EquipmentShare, 1709682 Custom Truck, 752714 McGrath, 1759824 Alta, 40211 GATX', '1590364 FTAI, 71829 NPK'),
    'trade_supplies': ('distributors of industrial and building supplies', '', '277135 Grainger, 815556 Fastenal, 1003078 MSC, 109563 Applied Industrial, 1020710 DXP, 929008 WESCO, 205402 Graybar, 2011641 Ferguson, 105016 Watsco, 1856525 Core & Main, 945841 Pool, 1650729 SiteOne, 703604 Distribution Solutions, 945114 Global Industrial, 1236275 QXO, 1328581 Boise, 1301787 BlueLinx, 1316835 Builders', ''),
    'education': ('education companies', '8200 8351', '1651562 Coursera, 1562088 Duolingo, 1774675 Skillsoft', '104889 Graham, 2051587 BEST'),
}

# How people write a name where the registered one is stiff, shouting or out of date.
SAY_TEXT = '''
320193 Apple, 1397187 Lululemon, 63908 McDonald's, 1652044 Alphabet, 51143 IBM, 40545 GE Aerospace, 1996810 GE Vernova, 1932393 GE HealthCare, 1090727 UPS, 1744489 Disney, 1018724 Amazon,
1041061 Yum! Brands, 807882 Jack in the Box, 1058090 Chipotle, 821002 G-III Apparel, 103379 VF Corp, 1530721 Capri Holdings, 764478 Best Buy, 909832 Costco, 885639 Kohl's, 1618673 Performance Food Group,
81061 Publix, 898173 O'Reilly Auto Parts, 866787 AutoZone, 350698 AutoNation, 1170010 CarMax, 1002590 Star Group, 1579091 Instacart, 1084869 1-800-Flowers, 1402829 Orion Group, 1891027 MNTN, 1013880 TTEC, 1720420 IBEX, 824142 AAON, 832101 IDEX, 1877322 ESAB, 314203 McEwen, 1564408 Snap, 1543151 Uber,
16160 Cal-Maine Foods, 880117 John B. Sanfilippo & Son, 1047340 Del Monte, 63754 McCormick, 1530950 Post Holdings, 91419 J.M. Smucker, 7084 ADM, 1996862 Bunge, 21344 Coca-Cola, 1341766 Celsius Holdings,
1021561 Nu Skin, 10795 Becton Dickinson, 1459839 SI-BONE, 12208 Bio-Rad, 842023 Bio-Techne, 1478242 IQVIA, 1060955 ICON, 1100682 Charles River Laboratories, 927066 DaVita, 2001184 PACS Group, 1125376 Ensign Group,
1077183 NeoGenomics, 927653 McKesson, 1169445 TruBridge, 1656472 Cronos Group, 1326801 Meta, 1321655 Palantir, 891103 Match Group, 1800227 People Inc., 1671933 The Trade Desk, 1840502 Taboola,
1058290 Cognizant, 1352010 EPAM, 16058 CACI, 1408198 MSCI, 944148 CBIZ, 1057352 CoStar Group, 8670 ADP, 937098 TriNet, 1809104 Alight, 1428336 HealthEquity, 1590955 Paycom, 1617553 ZipRecruiter,
1136893 FIS, 1973239 Arm, 2488 AMD, 707549 Lam Research, 723125 Micron, 1045810 Nvidia, 1375365 Supermicro, 1645590 HPE, 729580 Bel Fuse, 1177394 TD Synnex, 1078075 NetScout, 936395 Ciena, 926282 Adtran,
732712 Verizon, 1283699 T-Mobile, 1091667 Charter, 18926 Lumen, 1564708 News Corp, 1754301 Fox Corp, 58361 Lee Enterprises, 1973266 TKO Group, 1810806 Unity, 946581 Take-Two, 1158463 JetBlue, 793733 SkyWest, 1670076 Frontier Airlines, 766421 Alaska Air Group,
1300514 Las Vegas Sands, 789570 MGM Resorts, 1747079 Bally's, 921738 PENN Entertainment, 1636519 MSG Sports, 62234 Marcus Corp, 1009829 JAKKS Pacific, 37996 Ford, 75362 PACCAR, 908255 BorgWarner, 26780 Dana, 1670592 YETI,
934612 BNSF, 746515 Expeditors, 1043277 C.H. Robinson, 728535 J.B. Hunt, 1181412 SpaceX, 943452 Wabtec, 880266 AGCO, 897077 Alamo Group, 1037868 AMETEK, 2109150 INNIO, 773840 Honeywell, 1524472 Xylem, 849395 CRH, 1674335 JELD-WEN, 833444 Johnson Controls,
822416 PulteGroup, 105634 EMCOR, 868857 AECOM, 1796209 APi Group, 700923 MYR Group, 1048268 IES Holdings, 2015845 Everus, 1666700 DuPont, 2969 Air Products, 1219601 Crown Holdings, 9389 Ball Corp, 57131 La-Z-Boy, 1599617 DNOW,
1070423 Plains All American, 1039684 ONEOK, 1552000 MPLX, 107263 Williams Companies, 92122 Southern Company, 753308 NextEra Energy, 1031296 FirstEnergy, 2065636 SOLV Energy, 1419612 SolarEdge, 717954 UniFirst, 1138118 CBRE, 1037976 JLL, 1495932 AGNT, 1753162 Fathom Holdings,
1581091 RE/MAX, 906107 Vivmark, 1705696 VICI Properties, 912595 Mid-America Apartment Communities, 751364 NNN REIT, 40211 GATX, 1693736 EquipmentShare, 752714 McGrath RentCorp, 929008 WESCO, 277135 Grainger, 945841 Pool Corp, 723612 Avis, 1657853 Hertz, 85961 Ryder,
100517 United Airlines, 815097 Carnival, 884887 Royal Caribbean, 46765 Helmerich & Payne, 1075531 Booking Holdings, 1048286 Marriott, 1585689 Hilton, 1468174 Hyatt, 2041610 Paramount Skydance, 59478 Eli Lilly, 818686 Teva, 1800 Abbott, 97745 Thermo Fisher'''
# A company that moved to a new registration keeps its old figures under the old number.
MOVED = {96021: 2134688, 931182: 906107}


def fetch(url, path):
    if not os.path.exists(path):
        # The status is asked for, because a quarter without figures yet is a plain 404.
        code = subprocess.run(['curl', '-sL', '--retry', '2', '-m', '600', '-A', os.environ['SEC_USER_AGENT'], '-o', path + '.part', '-w', '%{http_code}', url], capture_output=True, text=True, check=True).stdout
        time.sleep(0.2)
        if code == '404': return None
        if code != '200': sys.exit(f'{url} answered {code}')
        os.replace(path + '.part', path)
    return path


def before(quarter, n=1):
    """('2026', 3) minus n quarters."""
    k = quarter[0] * 4 + quarter[1] - 1 - n
    return k // 4, k % 4 + 1


day = datetime.date.fromisoformat


def frame(folder, tag, quarter):
    name = f'CY{quarter[0]}Q{quarter[1]}'
    path = fetch(f'https://data.sec.gov/api/xbrl/frames/us-gaap/{tag}/USD/{name}.json', os.path.join(folder, f'{tag}-{name}.json'))
    if not path: return {}
    with open(path) as f: return {MOVED.get(d['cik'], d['cik']): (d['val'], day(d['start']), day(d['end']), d['entityName']) for d in json.load(f)['data']}


def sales(tags):
    """The largest figure of a company in a quarter."""
    return max((t[0] for t in tags), default=0)


def growth(now, then, beside):
    """Percent on a year earlier, or None. `now` and `then` hold one figure per tag, `beside` the sales of the quarters around."""
    both = [(a, b) for a, b in zip(now, then) if a and b and b[0] > 0
            and abs((a[2] - a[1]) - (b[2] - b[1])).days <= MAX_DAYS_APART and 350 <= (a[2] - b[2]).days <= 378]
    if not both: return None
    whole = WHOLE * sales(filter(None, now))
    totals = [(a, b) for a, b in zip(now[len(CONTRACTS):], then[len(CONTRACTS):]) if (a, b) in both and a[0] >= whole]
    a, b = max(totals or both, key=lambda x: x[0][0])
    # Only a part of its sales can be compared.
    if a[0] < whole: return None
    if a[0] < MIN_SALES: return None
    # Nobody sells five times as much as three months before: a slip in the units.
    if any(s and not 0.2 < a[0] / s < 5 for s in beside): return None
    g = round((a[0] / b[0] - 1) * 100, 1) + 0.0  # never -0.0
    return g if GROWTH[0] <= g <= GROWTH[1] else None


SUFFIXES = {'inc', 'incorporated', 'corp', 'corporation', 'co', 'company', 'companies', 'ltd', 'limited', 'plc', 'llc', 'llp', 'lp', 'sa', 'ag', 'nv', 'se', 'group', 'holdings', 'holding', 'com', 'the', 'de', 'new', 'adr'}


def tokens(name):
    """The same rule as nameTokens() in lib/agents/text.ts."""
    text = ''.join(c for c in unicodedata.normalize('NFKD', name) if not unicodedata.combining(c)).lower()
    text = re.sub(r"['’.]", '', re.sub(r'\.com\b', ' com', re.sub(r'/\s*[a-z]{2,3}/?$', '', text)))
    words = [w for w in re.split(r'[\W_]+', text) if w]
    while len(words) > 1 and words[-1] in SUFFIXES: words.pop()
    return words[1:] if len(words) > 1 and words[0] == 'the' else words


SHORT_WORDS = re.compile(r'^(?:air|art|bed|big|box|car|eli|gap|gas|jet|key|new|oil|old|one|red|sea|sun|two)$', re.I)


def display(name):
    """Much like displayName() in lib/agents/entity.ts: "DELTA AIR LINES, INC." -> "Delta Air Lines"."""
    def word(i, w):
        if i and w in ('OF', 'AND', 'THE', 'FOR'): return w.lower()
        def part(m):
            p = m[0]
            return p[0] + p[1:].lower() if w == w.upper() and '&' not in w and (len(p) > 3 or SHORT_WORDS.match(p) or p in ('INC', 'LTD', 'CO')) else p
        return re.sub(r'[A-Z]+', part, w)
    words = [word(i, w) for i, w in enumerate(re.sub(r'\s*/\s*(?:[A-Z]{2,3}/?)?$', '', name.replace('’', "'")).replace(',', '').split())]
    core = tokens(name)
    while len(words) > 1 and tokens(' '.join(words[:-1])) == core: words.pop()
    if len(words) > 1 and words[0].lower() == 'the' and tokens(' '.join(words[1:])) == core: words = words[1:]
    return re.sub(r"'S\b", "'s", ' '.join(words))


def listed(text):
    """'829224 Starbucks, 66740 3M' -> {829224: 'Starbucks', 66740: '3M'}"""
    return {int(n): name for n, name in (x.strip().split(' ', 1) for x in text.split(',') if x.strip())}


SAY = listed(SAY_TEXT.replace('\n', ' '))


def codes(folder):
    """{company: industry code} from the two newest data sets."""
    with open(fetch(SETS, os.path.join(folder, 'sets.html')), encoding='utf8') as f: links = re.findall(r'href="([^"]*/(\d{4}q\d)\.zip)"', f.read())
    out = {}
    for href, name in sorted(links, key=lambda x: x[1], reverse=True)[:2]:
        with zipfile.ZipFile(fetch('https://www.sec.gov' + href, os.path.join(folder, name + '.zip'))) as z, z.open('sub.txt') as f:
            for row in csv.DictReader(io.TextIOWrapper(f, 'utf8'), delimiter='\t', quoting=csv.QUOTE_NONE):
                if row['sic']: out.setdefault(int(row['cik']), row['sic'])
    return out


def code_of(cik, folder):
    """For a company that is in neither set."""
    path = fetch(f'https://data.sec.gov/submissions/CIK{cik:010d}.json', os.path.join(folder, f'sub-{cik}.json'))
    if not path: return ''
    with open(path) as f: return json.load(f).get('sic') or ''


def main(folder):
    today = datetime.date.today()
    newest = before((today.year, (today.month + 2) // 3))
    # A quarter counts as filled when nearly as many have filed as for the one before. The last one of a year never is:
    # most companies only file the whole year then.
    filled = lambda q: len(frame(folder, TAGS[0], q))
    while filled(newest) < 0.75 * filled(before(newest)): newest = before(newest)
    quarters = [before(newest, n) for n in range(3)]
    data = {q: [frame(folder, t, q) for t in TAGS] for q in quarters + [before(newest, n) for n in range(3, 7)]}
    with open(fetch('https://www.sec.gov/files/company_tickers.json', os.path.join(folder, 'tickers.json'))) as f: rows = json.load(f).values()
    traded = {}
    for x in rows: traded.setdefault(x['cik_str'], x['title'])
    # Reports filed for a parent and its subsidiaries at once ("Duke Energy", "Prologis") at times stand under the number
    # of a subsidiary, though with the parent's name and figures.
    known = [(c, tokens(f[3])) for frames in data.values() for d in frames for c, f in d.items() if c in traded]
    parents = {' '.join(name): c for own in (False, True) for c, name in known if own == (name == tokens(traded[c]))}
    for frames in data.values():
        for d in frames:
            for c, f in list(d.items()):
                name = tokens(f[3])
                parent = parents.get(' '.join(name))
                if parent and parent != c and (c not in traded or tokens(traded[c]) != name):
                    del d[c]
                    d.setdefault(parent, f)
    of = lambda q, c: [d.get(c) for d in data[q]]
    total = lambda q, c: sales(filter(None, of(q, c)))

    called = {c: f[3] for q in reversed(quarters) for d in data[q] for c, f in d.items()}
    growths = {}
    for c in called:
        row = [growth(of(q, c), of(before(q, 4), c), [total(x, c) for x in (before(q), before(q, -1)) if x in data]) for q in quarters]
        if any(g is not None for g in row): growths[c] = (row, next(total(q, c) for q, g in zip(quarters, row) if g is not None))
    sic = codes(folder)

    placed, groups, wrong = {}, {}, []
    for group, (_, _, added, removed) in GROUPS.items():
        for c, name in {**listed(added), **listed(removed)}.items():
            c = MOVED.get(c, c)
            if c in called and name.lower() not in called[c].replace('\xa0', ' ').replace('’', "'").lower() + ' ' + traded.get(c, '').lower(): wrong.append(f'{group}: {c} is {called[c]}, not {name}')
        for c in listed(added):
            c = MOVED.get(c, c)
            if c in placed: wrong.append(f'{c} {called.get(c)} is in {placed[c]} and {group}')
            placed[c] = group
    if wrong: sys.exit('\n'.join(wrong))
    by_code = {s: g for g, (_, text, _, _) in GROUPS.items() for s in text.split()}
    for c in growths:
        # Subsidiaries that file because of their bonds have no shares of their own.
        if c in placed or c not in traded: continue
        g = by_code.get(sic.get(c) or code_of(c, folder))
        if g and c not in listed(GROUPS[g][3]): placed[c] = g
    names = {}
    for group, (name, _, _, _) in GROUPS.items():
        members = {c: [*growths[c][0], round(growths[c][1] / 1e6)] for c in placed if placed[c] == group and c in growths}
        members = dict(sorted(members.items(), key=lambda x: -x[1][-1]))
        counts = [sum(m[i] is not None for m in members.values()) for i in range(len(quarters))]
        if max(counts) <= MIN_OTHERS:
            print(f'LEFT OUT {group}: {counts}')
            continue
        groups[group] = {'name': name, 'members': members}
        # Of the two spellings the SEC keeps, the one that does not shout.
        for c in members: names[c] = SAY.get(c) or display(min((called[c].replace('\xa0', ' '), traded.get(c, called[c])), key=str.isupper))
        medians = [f'{statistics.median(v):.1f} of {len(v)}' for i in range(len(quarters)) if (v := [m[i] for m in members.values() if m[i] is not None])]
        print(f'{group} | {name} | {"; ".join(medians)}\n    ' + ', '.join(f'{names[c]} {m[0]}' for c, m in list(members.items())[:10]))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    result = {'built': today.isoformat(), 'source': 'SEC XBRL frames and Financial Statement Data Sets', 'quarters': [f'{y}Q{q}' for y, q in quarters], 'groups': groups, 'names': names}
    with open(OUT, 'w') as f: json.dump(result, f, separators=(',', ':'), ensure_ascii=False)
    print(result['quarters'], len(groups), 'groups', len(names), 'companies', os.path.getsize(OUT), 'bytes')


if __name__ == '__main__':
    if not os.environ.get('SEC_USER_AGENT'): sys.exit('Set SEC_USER_AGENT first: the SEC asks for a contact.')
    with tempfile.TemporaryDirectory() as temporary:
        folder = sys.argv[1] if len(sys.argv) > 1 else temporary
        os.makedirs(folder, exist_ok=True)
        main(folder)
