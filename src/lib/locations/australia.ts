export type AustralianStateCode =
  | "NSW"
  | "VIC"
  | "QLD"
  | "WA"
  | "SA"
  | "TAS"
  | "ACT"
  | "NT";

export interface AustralianStateInfo {
  code: AustralianStateCode;
  name: string;
  postcodeRanges: Array<[number, number]>;
  defaultCenter: { lat: number; lng: number };
}

export interface AustralianSuburbEntry {
  suburb: string;
  city: string;
  state: AustralianStateCode;
  postcode: string;
  lat: number;
  lng: number;
}

export interface LocationSelection {
  label: string;
  type: "suburb" | "city" | "postcode" | "state";
  suburb?: string;
  city?: string;
  state?: AustralianStateCode;
  postcode?: string;
}

export const AUSTRALIAN_STATES: readonly AustralianStateInfo[] = [
  {
    code: "NSW",
    name: "New South Wales",
    postcodeRanges: [
      [1000, 1999],
      [2000, 2599],
      [2619, 2899],
      [2921, 2999],
    ],
    defaultCenter: { lat: -33.8688, lng: 151.2093 },
  },
  {
    code: "VIC",
    name: "Victoria",
    postcodeRanges: [
      [3000, 3999],
      [8000, 8999],
    ],
    defaultCenter: { lat: -37.8136, lng: 144.9631 },
  },
  {
    code: "QLD",
    name: "Queensland",
    postcodeRanges: [
      [4000, 4999],
      [9000, 9999],
    ],
    defaultCenter: { lat: -27.4705, lng: 153.026 },
  },
  {
    code: "WA",
    name: "Western Australia",
    postcodeRanges: [
      [6000, 6797],
      [6800, 6999],
    ],
    defaultCenter: { lat: -31.9505, lng: 115.8605 },
  },
  {
    code: "SA",
    name: "South Australia",
    postcodeRanges: [
      [5000, 5799],
      [5800, 5999],
    ],
    defaultCenter: { lat: -34.9285, lng: 138.6007 },
  },
  {
    code: "TAS",
    name: "Tasmania",
    postcodeRanges: [
      [7000, 7799],
      [7800, 7999],
    ],
    defaultCenter: { lat: -42.8821, lng: 147.3272 },
  },
  {
    code: "ACT",
    name: "Australian Capital Territory",
    postcodeRanges: [
      [200, 299],
      [2600, 2618],
      [2900, 2920],
    ],
    defaultCenter: { lat: -35.2809, lng: 149.13 },
  },
  {
    code: "NT",
    name: "Northern Territory",
    postcodeRanges: [
      [800, 899],
      [900, 999],
    ],
    defaultCenter: { lat: -12.4634, lng: 130.8456 },
  },
] as const;

export const STATE_NAME_TO_CODE: Record<string, AustralianStateCode> = {
  nsw: "NSW",
  "new south wales": "NSW",
  vic: "VIC",
  victoria: "VIC",
  qld: "QLD",
  queensland: "QLD",
  wa: "WA",
  "western australia": "WA",
  sa: "SA",
  "south australia": "SA",
  tas: "TAS",
  tasmania: "TAS",
  act: "ACT",
  "australian capital territory": "ACT",
  nt: "NT",
  "northern territory": "NT",
};

export const CITIES_BY_STATE: Record<AustralianStateCode, readonly string[]> = {
  NSW: [
    "Sydney",
    "Newcastle",
    "Wollongong",
    "Central Coast",
    "Byron Bay",
    "Coffs Harbour",
    "Port Macquarie",
    "Wagga Wagga",
    "Albury",
    "Tamworth",
    "Dubbo",
  ],
  VIC: [
    "Melbourne",
    "Geelong",
    "Ballarat",
    "Bendigo",
    "Mornington Peninsula",
    "Shepparton",
    "Mildura",
    "Warrnambool",
  ],
  QLD: [
    "Brisbane",
    "Gold Coast",
    "Sunshine Coast",
    "Cairns",
    "Townsville",
    "Toowoomba",
    "Mackay",
    "Rockhampton",
    "Bundaberg",
  ],
  WA: [
    "Perth",
    "Fremantle",
    "Mandurah",
    "Bunbury",
    "Broome",
    "Geraldton",
    "Albany",
    "Kalgoorlie",
  ],
  SA: [
    "Adelaide",
    "Mount Gambier",
    "Victor Harbor",
    "Barossa Valley",
    "Whyalla",
    "Port Augusta",
  ],
  TAS: ["Hobart", "Launceston", "Devonport", "Burnie"],
  ACT: ["Canberra"],
  NT: ["Darwin", "Palmerston", "Alice Springs", "Katherine"],
};

export const AUSTRALIAN_SUBURBS: readonly AustralianSuburbEntry[] = [
  // ── NSW: Greater Western Sydney & Outer West ────────────────────────────────
  { suburb: "Saint Marys", city: "Sydney", state: "NSW", postcode: "2760", lat: -33.7667, lng: 150.7745 },
  { suburb: "St Marys", city: "Sydney", state: "NSW", postcode: "2760", lat: -33.7667, lng: 150.7745 },
  { suburb: "North St Marys", city: "Sydney", state: "NSW", postcode: "2760", lat: -33.7512, lng: 150.7751 },
  { suburb: "Colyton", city: "Sydney", state: "NSW", postcode: "2760", lat: -33.7768, lng: 150.7995 },
  { suburb: "Oxley Park", city: "Sydney", state: "NSW", postcode: "2760", lat: -33.7695, lng: 150.7955 },
  { suburb: "St Clair", city: "Sydney", state: "NSW", postcode: "2759", lat: -33.7945, lng: 150.7858 },
  { suburb: "Erskine Park", city: "Sydney", state: "NSW", postcode: "2759", lat: -33.8091, lng: 150.8065 },
  { suburb: "Werrington", city: "Sydney", state: "NSW", postcode: "2747", lat: -33.7536, lng: 150.7524 },
  { suburb: "Werrington Downs", city: "Sydney", state: "NSW", postcode: "2747", lat: -33.7438, lng: 150.7429 },
  { suburb: "Werrington County", city: "Sydney", state: "NSW", postcode: "2747", lat: -33.7492, lng: 150.7441 },
  { suburb: "Claremont Meadows", city: "Sydney", state: "NSW", postcode: "2747", lat: -33.7795, lng: 150.7515 },
  { suburb: "Kingswood", city: "Sydney", state: "NSW", postcode: "2747", lat: -33.7611, lng: 150.7204 },
  { suburb: "Cambridge Park", city: "Sydney", state: "NSW", postcode: "2747", lat: -33.7428, lng: 150.7224 },
  { suburb: "Caddens", city: "Sydney", state: "NSW", postcode: "2747", lat: -33.7765, lng: 150.7336 },
  { suburb: "Orchard Hills", city: "Sydney", state: "NSW", postcode: "2748", lat: -33.8035, lng: 150.7338 },
  { suburb: "Penrith", city: "Sydney", state: "NSW", postcode: "2750", lat: -33.7511, lng: 150.6942 },
  { suburb: "Emu Plains", city: "Sydney", state: "NSW", postcode: "2750", lat: -33.7458, lng: 150.6656 },
  { suburb: "Glenmore Park", city: "Sydney", state: "NSW", postcode: "2745", lat: -33.7944, lng: 150.6788 },
  { suburb: "Cranebrook", city: "Sydney", state: "NSW", postcode: "2749", lat: -33.7118, lng: 150.7082 },
  { suburb: "Mount Druitt", city: "Sydney", state: "NSW", postcode: "2770", lat: -33.7689, lng: 150.8195 },
  { suburb: "Minchinbury", city: "Sydney", state: "NSW", postcode: "2770", lat: -33.7848, lng: 150.8245 },
  { suburb: "Rooty Hill", city: "Sydney", state: "NSW", postcode: "2766", lat: -33.7712, lng: 150.8442 },
  { suburb: "Eastern Creek", city: "Sydney", state: "NSW", postcode: "2766", lat: -33.8012, lng: 150.8588 },
  { suburb: "Blacktown", city: "Sydney", state: "NSW", postcode: "2148", lat: -33.771, lng: 150.9063 },
  { suburb: "Seven Hills", city: "Sydney", state: "NSW", postcode: "2147", lat: -33.7737, lng: 150.9355 },
  { suburb: "Toongabbie", city: "Sydney", state: "NSW", postcode: "2146", lat: -33.7888, lng: 150.9513 },
  { suburb: "Quakers Hill", city: "Sydney", state: "NSW", postcode: "2763", lat: -33.7336, lng: 150.8856 },
  { suburb: "Schofields", city: "Sydney", state: "NSW", postcode: "2762", lat: -33.7025, lng: 150.8732 },
  { suburb: "Marsden Park", city: "Sydney", state: "NSW", postcode: "2765", lat: -33.6948, lng: 150.8384 },
  { suburb: "The Ponds", city: "Sydney", state: "NSW", postcode: "2769", lat: -33.7042, lng: 150.9047 },
  { suburb: "Rouse Hill", city: "Sydney", state: "NSW", postcode: "2155", lat: -33.6845, lng: 150.9228 },
  { suburb: "Kellyville", city: "Sydney", state: "NSW", postcode: "2155", lat: -33.7115, lng: 150.9522 },
  { suburb: "Castle Hill", city: "Sydney", state: "NSW", postcode: "2154", lat: -33.7318, lng: 151.0044 },
  { suburb: "Bella Vista", city: "Sydney", state: "NSW", postcode: "2153", lat: -33.7366, lng: 150.9571 },
  { suburb: "Baulkham Hills", city: "Sydney", state: "NSW", postcode: "2153", lat: -33.7606, lng: 150.9922 },
  { suburb: "Parramatta", city: "Sydney", state: "NSW", postcode: "2150", lat: -33.815, lng: 151.0011 },
  { suburb: "Westmead", city: "Sydney", state: "NSW", postcode: "2145", lat: -33.8069, lng: 150.9869 },
  { suburb: "Merrylands", city: "Sydney", state: "NSW", postcode: "2160", lat: -33.8358, lng: 150.9912 },
  { suburb: "Auburn", city: "Sydney", state: "NSW", postcode: "2144", lat: -33.8495, lng: 151.0325 },
  { suburb: "Lidcombe", city: "Sydney", state: "NSW", postcode: "2141", lat: -33.8642, lng: 151.0454 },
  { suburb: "Strathfield", city: "Sydney", state: "NSW", postcode: "2135", lat: -33.8732, lng: 151.0938 },
  { suburb: "Burwood", city: "Sydney", state: "NSW", postcode: "2134", lat: -33.8772, lng: 151.104 },
  { suburb: "Bankstown", city: "Sydney", state: "NSW", postcode: "2200", lat: -33.9182, lng: 151.0351 },
  { suburb: "Liverpool", city: "Sydney", state: "NSW", postcode: "2170", lat: -33.9209, lng: 150.9231 },
  { suburb: "Fairfield", city: "Sydney", state: "NSW", postcode: "2165", lat: -33.8722, lng: 150.9562 },
  { suburb: "Cabramatta", city: "Sydney", state: "NSW", postcode: "2166", lat: -33.8942, lng: 150.9367 },
  { suburb: "Campbelltown", city: "Sydney", state: "NSW", postcode: "2560", lat: -34.065, lng: 150.8142 },
  { suburb: "Camden", city: "Sydney", state: "NSW", postcode: "2570", lat: -34.0544, lng: 150.6958 },

  // ── NSW: Inner Sydney, East, North & South ──────────────────────────────────
  { suburb: "Sydney CBD", city: "Sydney", state: "NSW", postcode: "2000", lat: -33.8688, lng: 151.2093 },
  { suburb: "Sydney", city: "Sydney", state: "NSW", postcode: "2000", lat: -33.8688, lng: 151.2093 },
  { suburb: "Surry Hills", city: "Sydney", state: "NSW", postcode: "2010", lat: -33.8861, lng: 151.2111 },
  { suburb: "Darlinghurst", city: "Sydney", state: "NSW", postcode: "2010", lat: -33.8778, lng: 151.2194 },
  { suburb: "Redfern", city: "Sydney", state: "NSW", postcode: "2016", lat: -33.8933, lng: 151.2046 },
  { suburb: "Alexandria", city: "Sydney", state: "NSW", postcode: "2015", lat: -33.9082, lng: 151.1966 },
  { suburb: "Mascot", city: "Sydney", state: "NSW", postcode: "2020", lat: -33.9269, lng: 151.1922 },
  { suburb: "Sydney Airport", city: "Sydney", state: "NSW", postcode: "2020", lat: -33.9399, lng: 151.1753 },
  { suburb: "Botany", city: "Sydney", state: "NSW", postcode: "2019", lat: -33.9461, lng: 151.1966 },
  { suburb: "Bondi", city: "Sydney", state: "NSW", postcode: "2026", lat: -33.8915, lng: 151.2767 },
  { suburb: "Bondi Junction", city: "Sydney", state: "NSW", postcode: "2022", lat: -33.8914, lng: 151.2477 },
  { suburb: "Randwick", city: "Sydney", state: "NSW", postcode: "2031", lat: -33.9142, lng: 151.2414 },
  { suburb: "Coogee", city: "Sydney", state: "NSW", postcode: "2034", lat: -33.9209, lng: 151.2554 },
  { suburb: "Maroubra", city: "Sydney", state: "NSW", postcode: "2035", lat: -33.9498, lng: 151.2442 },
  { suburb: "Newtown", city: "Sydney", state: "NSW", postcode: "2042", lat: -33.8975, lng: 151.1794 },
  { suburb: "Marrickville", city: "Sydney", state: "NSW", postcode: "2204", lat: -33.9111, lng: 151.155 },
  { suburb: "North Sydney", city: "Sydney", state: "NSW", postcode: "2060", lat: -33.839, lng: 151.2072 },
  { suburb: "Crows Nest", city: "Sydney", state: "NSW", postcode: "2065", lat: -33.8266, lng: 151.201 },
  { suburb: "Chatswood", city: "Sydney", state: "NSW", postcode: "2067", lat: -33.7969, lng: 151.1831 },
  { suburb: "Ryde", city: "Sydney", state: "NSW", postcode: "2112", lat: -33.815, lng: 151.1011 },
  { suburb: "Macquarie Park", city: "Sydney", state: "NSW", postcode: "2113", lat: -33.7782, lng: 151.1243 },
  { suburb: "Epping", city: "Sydney", state: "NSW", postcode: "2121", lat: -33.7726, lng: 151.0818 },
  { suburb: "Hornsby", city: "Sydney", state: "NSW", postcode: "2077", lat: -33.7037, lng: 151.0987 },
  { suburb: "Manly", city: "Sydney", state: "NSW", postcode: "2095", lat: -33.7969, lng: 151.284 },
  { suburb: "Dee Why", city: "Sydney", state: "NSW", postcode: "2099", lat: -33.7518, lng: 151.2873 },
  { suburb: "Hurstville", city: "Sydney", state: "NSW", postcode: "2220", lat: -33.9675, lng: 151.1029 },
  { suburb: "Kogarah", city: "Sydney", state: "NSW", postcode: "2217", lat: -33.9631, lng: 151.1328 },
  { suburb: "Rockdale", city: "Sydney", state: "NSW", postcode: "2216", lat: -33.9522, lng: 151.1389 },
  { suburb: "Miranda", city: "Sydney", state: "NSW", postcode: "2228", lat: -34.0342, lng: 151.1027 },
  { suburb: "Cronulla", city: "Sydney", state: "NSW", postcode: "2230", lat: -34.0544, lng: 151.152 },
  { suburb: "Sutherland", city: "Sydney", state: "NSW", postcode: "2232", lat: -34.0315, lng: 151.0574 },

  // ── NSW: Regional ───────────────────────────────────────────────────────────
  { suburb: "Newcastle", city: "Newcastle", state: "NSW", postcode: "2300", lat: -32.9283, lng: 151.7817 },
  { suburb: "Charlestown", city: "Newcastle", state: "NSW", postcode: "2290", lat: -32.9636, lng: 151.6939 },
  { suburb: "Maitland", city: "Newcastle", state: "NSW", postcode: "2320", lat: -32.7336, lng: 151.5546 },
  { suburb: "Wollongong", city: "Wollongong", state: "NSW", postcode: "2500", lat: -34.4278, lng: 150.8931 },
  { suburb: "Shellharbour", city: "Wollongong", state: "NSW", postcode: "2529", lat: -34.5819, lng: 150.8655 },
  { suburb: "Gosford", city: "Central Coast", state: "NSW", postcode: "2250", lat: -33.4269, lng: 151.3417 },
  { suburb: "Tuggerah", city: "Central Coast", state: "NSW", postcode: "2259", lat: -33.3061, lng: 151.4216 },
  { suburb: "Byron Bay", city: "Byron Bay", state: "NSW", postcode: "2481", lat: -28.6474, lng: 153.602 },
  { suburb: "Coffs Harbour", city: "Coffs Harbour", state: "NSW", postcode: "2450", lat: -30.2963, lng: 153.1157 },
  { suburb: "Port Macquarie", city: "Port Macquarie", state: "NSW", postcode: "2444", lat: -31.4333, lng: 152.9 },
  { suburb: "Wagga Wagga", city: "Wagga Wagga", state: "NSW", postcode: "2650", lat: -35.1082, lng: 147.3598 },
  { suburb: "Albury", city: "Albury", state: "NSW", postcode: "2640", lat: -36.0737, lng: 146.9135 },
  { suburb: "Tamworth", city: "Tamworth", state: "NSW", postcode: "2340", lat: -31.0927, lng: 150.932 },
  { suburb: "Dubbo", city: "Dubbo", state: "NSW", postcode: "2830", lat: -32.2569, lng: 148.6011 },

  // ── VIC: Greater Melbourne & Regional ───────────────────────────────────────
  { suburb: "Melbourne CBD", city: "Melbourne", state: "VIC", postcode: "3000", lat: -37.8136, lng: 144.9631 },
  { suburb: "Melbourne", city: "Melbourne", state: "VIC", postcode: "3000", lat: -37.8136, lng: 144.9631 },
  { suburb: "Docklands", city: "Melbourne", state: "VIC", postcode: "3008", lat: -37.815, lng: 144.946 },
  { suburb: "Southbank", city: "Melbourne", state: "VIC", postcode: "3006", lat: -37.8226, lng: 144.9643 },
  { suburb: "South Melbourne", city: "Melbourne", state: "VIC", postcode: "3205", lat: -37.8325, lng: 144.959 },
  { suburb: "Carlton", city: "Melbourne", state: "VIC", postcode: "3053", lat: -37.8001, lng: 144.9671 },
  { suburb: "Fitzroy", city: "Melbourne", state: "VIC", postcode: "3065", lat: -37.7984, lng: 144.9787 },
  { suburb: "Richmond", city: "Melbourne", state: "VIC", postcode: "3121", lat: -37.8183, lng: 145.0018 },
  { suburb: "South Yarra", city: "Melbourne", state: "VIC", postcode: "3141", lat: -37.8396, lng: 144.9918 },
  { suburb: "Prahran", city: "Melbourne", state: "VIC", postcode: "3181", lat: -37.8511, lng: 144.9942 },
  { suburb: "St Kilda", city: "Melbourne", state: "VIC", postcode: "3182", lat: -37.8679, lng: 144.981 },
  { suburb: "Brighton", city: "Melbourne", state: "VIC", postcode: "3186", lat: -37.9064, lng: 145.0028 },
  { suburb: "Footscray", city: "Melbourne", state: "VIC", postcode: "3011", lat: -37.7997, lng: 144.8994 },
  { suburb: "Sunshine", city: "Melbourne", state: "VIC", postcode: "3020", lat: -37.7886, lng: 144.8329 },
  { suburb: "Werribee", city: "Melbourne", state: "VIC", postcode: "3030", lat: -37.9001, lng: 144.6612 },
  { suburb: "Point Cook", city: "Melbourne", state: "VIC", postcode: "3030", lat: -37.9144, lng: 144.7495 },
  { suburb: "Tarneit", city: "Melbourne", state: "VIC", postcode: "3029", lat: -37.8407, lng: 144.6968 },
  { suburb: "Tullamarine", city: "Melbourne", state: "VIC", postcode: "3043", lat: -37.6989, lng: 144.883 },
  { suburb: "Melbourne Airport", city: "Melbourne", state: "VIC", postcode: "3045", lat: -37.669, lng: 144.841 },
  { suburb: "Essendon", city: "Melbourne", state: "VIC", postcode: "3040", lat: -37.7528, lng: 144.9163 },
  { suburb: "Brunswick", city: "Melbourne", state: "VIC", postcode: "3056", lat: -37.7667, lng: 144.9614 },
  { suburb: "Coburg", city: "Melbourne", state: "VIC", postcode: "3058", lat: -37.7435, lng: 144.9669 },
  { suburb: "Preston", city: "Melbourne", state: "VIC", postcode: "3072", lat: -37.7429, lng: 145.0082 },
  { suburb: "Craigieburn", city: "Melbourne", state: "VIC", postcode: "3064", lat: -37.5969, lng: 144.9147 },
  { suburb: "Epping", city: "Melbourne", state: "VIC", postcode: "3076", lat: -37.6499, lng: 145.0196 },
  { suburb: "Box Hill", city: "Melbourne", state: "VIC", postcode: "3128", lat: -37.8195, lng: 145.1225 },
  { suburb: "Doncaster", city: "Melbourne", state: "VIC", postcode: "3108", lat: -37.7858, lng: 145.1241 },
  { suburb: "Ringwood", city: "Melbourne", state: "VIC", postcode: "3134", lat: -37.8153, lng: 145.2292 },
  { suburb: "Glen Waverley", city: "Melbourne", state: "VIC", postcode: "3150", lat: -37.8781, lng: 145.1647 },
  { suburb: "Clayton", city: "Melbourne", state: "VIC", postcode: "3168", lat: -37.915, lng: 145.1292 },
  { suburb: "Oakleigh", city: "Melbourne", state: "VIC", postcode: "3166", lat: -37.8998, lng: 145.0913 },
  { suburb: "Chadstone", city: "Melbourne", state: "VIC", postcode: "3148", lat: -37.8856, lng: 145.083 },
  { suburb: "Dandenong", city: "Melbourne", state: "VIC", postcode: "3175", lat: -37.9875, lng: 145.2148 },
  { suburb: "Springvale", city: "Melbourne", state: "VIC", postcode: "3171", lat: -37.9492, lng: 145.1518 },
  { suburb: "Frankston", city: "Melbourne", state: "VIC", postcode: "3199", lat: -38.1414, lng: 145.1226 },
  { suburb: "Cranbourne", city: "Melbourne", state: "VIC", postcode: "3977", lat: -38.0996, lng: 145.2834 },
  { suburb: "Berwick", city: "Melbourne", state: "VIC", postcode: "3806", lat: -38.031, lng: 145.3463 },
  { suburb: "Geelong", city: "Geelong", state: "VIC", postcode: "3220", lat: -38.1499, lng: 144.3617 },
  { suburb: "Ballarat", city: "Ballarat", state: "VIC", postcode: "3350", lat: -37.5622, lng: 143.8503 },
  { suburb: "Bendigo", city: "Bendigo", state: "VIC", postcode: "3550", lat: -36.757, lng: 144.2794 },

  // ── QLD: Brisbane, Gold Coast, Sunshine Coast & Regional ───────────────────
  { suburb: "Brisbane CBD", city: "Brisbane", state: "QLD", postcode: "4000", lat: -27.4705, lng: 153.026 },
  { suburb: "Brisbane", city: "Brisbane", state: "QLD", postcode: "4000", lat: -27.4705, lng: 153.026 },
  { suburb: "South Brisbane", city: "Brisbane", state: "QLD", postcode: "4101", lat: -27.4793, lng: 153.0185 },
  { suburb: "Fortitude Valley", city: "Brisbane", state: "QLD", postcode: "4006", lat: -27.4569, lng: 153.0352 },
  { suburb: "Brisbane Airport", city: "Brisbane", state: "QLD", postcode: "4008", lat: -27.3942, lng: 153.1218 },
  { suburb: "Hamilton", city: "Brisbane", state: "QLD", postcode: "4007", lat: -27.4383, lng: 153.0631 },
  { suburb: "Chermside", city: "Brisbane", state: "QLD", postcode: "4032", lat: -27.386, lng: 153.0315 },
  { suburb: "Indooroopilly", city: "Brisbane", state: "QLD", postcode: "4068", lat: -27.499, lng: 152.9746 },
  { suburb: "Sunnybank", city: "Brisbane", state: "QLD", postcode: "4109", lat: -27.579, lng: 153.062 },
  { suburb: "Mount Gravatt", city: "Brisbane", state: "QLD", postcode: "4122", lat: -27.5422, lng: 153.0772 },
  { suburb: "Logan Central", city: "Brisbane", state: "QLD", postcode: "4114", lat: -27.6388, lng: 153.1095 },
  { suburb: "Ipswich", city: "Brisbane", state: "QLD", postcode: "4305", lat: -27.6147, lng: 152.7609 },
  { suburb: "North Lakes", city: "Brisbane", state: "QLD", postcode: "4509", lat: -27.2323, lng: 153.0185 },
  { suburb: "Surfers Paradise", city: "Gold Coast", state: "QLD", postcode: "4217", lat: -28.0027, lng: 153.4296 },
  { suburb: "Gold Coast", city: "Gold Coast", state: "QLD", postcode: "4217", lat: -28.0167, lng: 153.4 },
  { suburb: "Southport", city: "Gold Coast", state: "QLD", postcode: "4215", lat: -27.9672, lng: 153.4146 },
  { suburb: "Broadbeach", city: "Gold Coast", state: "QLD", postcode: "4218", lat: -28.0279, lng: 153.4317 },
  { suburb: "Robina", city: "Gold Coast", state: "QLD", postcode: "4226", lat: -28.0772, lng: 153.3845 },
  { suburb: "Coolangatta", city: "Gold Coast", state: "QLD", postcode: "4225", lat: -28.1683, lng: 153.5364 },
  { suburb: "Maroochydore", city: "Sunshine Coast", state: "QLD", postcode: "4558", lat: -26.6563, lng: 153.0906 },
  { suburb: "Noosa Heads", city: "Sunshine Coast", state: "QLD", postcode: "4567", lat: -26.3955, lng: 153.0933 },
  { suburb: "Caloundra", city: "Sunshine Coast", state: "QLD", postcode: "4551", lat: -26.8044, lng: 153.1333 },
  { suburb: "Cairns", city: "Cairns", state: "QLD", postcode: "4870", lat: -16.9186, lng: 145.7781 },
  { suburb: "Townsville", city: "Townsville", state: "QLD", postcode: "4810", lat: -19.259, lng: 146.8169 },
  { suburb: "Toowoomba", city: "Toowoomba", state: "QLD", postcode: "4350", lat: -27.5598, lng: 151.9507 },

  // ── WA: Perth & Regional ────────────────────────────────────────────────────
  { suburb: "Perth CBD", city: "Perth", state: "WA", postcode: "6000", lat: -31.9505, lng: 115.8605 },
  { suburb: "Perth", city: "Perth", state: "WA", postcode: "6000", lat: -31.9505, lng: 115.8605 },
  { suburb: "Perth Airport", city: "Perth", state: "WA", postcode: "6105", lat: -31.9403, lng: 115.9672 },
  { suburb: "Belmont", city: "Perth", state: "WA", postcode: "6104", lat: -31.9461, lng: 115.9277 },
  { suburb: "Victoria Park", city: "Perth", state: "WA", postcode: "6100", lat: -31.9737, lng: 115.8966 },
  { suburb: "Subiaco", city: "Perth", state: "WA", postcode: "6008", lat: -31.9484, lng: 115.8266 },
  { suburb: "Fremantle", city: "Perth", state: "WA", postcode: "6160", lat: -32.0569, lng: 115.7439 },
  { suburb: "Scarborough", city: "Perth", state: "WA", postcode: "6019", lat: -31.8944, lng: 115.7582 },
  { suburb: "Osborne Park", city: "Perth", state: "WA", postcode: "6017", lat: -31.9012, lng: 115.8141 },
  { suburb: "Joondalup", city: "Perth", state: "WA", postcode: "6027", lat: -31.745, lng: 115.7661 },
  { suburb: "Cannington", city: "Perth", state: "WA", postcode: "6107", lat: -32.0169, lng: 115.9367 },
  { suburb: "Midland", city: "Perth", state: "WA", postcode: "6056", lat: -31.8891, lng: 116.0085 },
  { suburb: "Morley", city: "Perth", state: "WA", postcode: "6062", lat: -31.8926, lng: 115.9022 },
  { suburb: "Rockingham", city: "Perth", state: "WA", postcode: "6168", lat: -32.2772, lng: 115.7305 },
  { suburb: "Mandurah", city: "Mandurah", state: "WA", postcode: "6210", lat: -32.5269, lng: 115.7217 },
  { suburb: "Bunbury", city: "Bunbury", state: "WA", postcode: "6230", lat: -33.3256, lng: 115.6396 },
  { suburb: "Broome", city: "Broome", state: "WA", postcode: "6725", lat: -17.9614, lng: 122.2359 },

  // ── SA: Adelaide & Regional ─────────────────────────────────────────────────
  { suburb: "Adelaide CBD", city: "Adelaide", state: "SA", postcode: "5000", lat: -34.9285, lng: 138.6007 },
  { suburb: "Adelaide", city: "Adelaide", state: "SA", postcode: "5000", lat: -34.9285, lng: 138.6007 },
  { suburb: "Adelaide Airport", city: "Adelaide", state: "SA", postcode: "5950", lat: -34.9461, lng: 138.5311 },
  { suburb: "Glenelg", city: "Adelaide", state: "SA", postcode: "5045", lat: -34.9803, lng: 138.5153 },
  { suburb: "Norwood", city: "Adelaide", state: "SA", postcode: "5067", lat: -34.9209, lng: 138.6331 },
  { suburb: "North Adelaide", city: "Adelaide", state: "SA", postcode: "5006", lat: -34.9065, lng: 138.596 },
  { suburb: "Port Adelaide", city: "Adelaide", state: "SA", postcode: "5015", lat: -34.8473, lng: 138.5045 },
  { suburb: "Marion", city: "Adelaide", state: "SA", postcode: "5043", lat: -35.0125, lng: 138.5554 },
  { suburb: "Modbury", city: "Adelaide", state: "SA", postcode: "5092", lat: -34.832, lng: 138.6852 },
  { suburb: "Salisbury", city: "Adelaide", state: "SA", postcode: "5108", lat: -34.7647, lng: 138.642 },
  { suburb: "Mount Gambier", city: "Mount Gambier", state: "SA", postcode: "5290", lat: -37.8284, lng: 140.7804 },

  // ── TAS: Hobart & Regional ──────────────────────────────────────────────────
  { suburb: "Hobart", city: "Hobart", state: "TAS", postcode: "7000", lat: -42.8821, lng: 147.3272 },
  { suburb: "Sandy Bay", city: "Hobart", state: "TAS", postcode: "7005", lat: -42.9001, lng: 147.3347 },
  { suburb: "Glenorchy", city: "Hobart", state: "TAS", postcode: "7010", lat: -42.8331, lng: 147.2747 },
  { suburb: "Cambridge", city: "Hobart", state: "TAS", postcode: "7170", lat: -42.8358, lng: 147.4658 },
  { suburb: "Launceston", city: "Launceston", state: "TAS", postcode: "7250", lat: -41.4332, lng: 147.1441 },
  { suburb: "Devonport", city: "Devonport", state: "TAS", postcode: "7310", lat: -41.1769, lng: 146.3515 },
  { suburb: "Burnie", city: "Burnie", state: "TAS", postcode: "7320", lat: -41.0528, lng: 145.9061 },

  // ── ACT: Canberra ───────────────────────────────────────────────────────────
  { suburb: "Canberra", city: "Canberra", state: "ACT", postcode: "2601", lat: -35.2809, lng: 149.13 },
  { suburb: "Braddon", city: "Canberra", state: "ACT", postcode: "2612", lat: -35.2715, lng: 149.1325 },
  { suburb: "Belconnen", city: "Canberra", state: "ACT", postcode: "2617", lat: -35.2386, lng: 149.0672 },
  { suburb: "Woden", city: "Canberra", state: "ACT", postcode: "2606", lat: -35.3446, lng: 149.0858 },
  { suburb: "Gungahlin", city: "Canberra", state: "ACT", postcode: "2912", lat: -35.1831, lng: 149.133 },
  { suburb: "Fyshwick", city: "Canberra", state: "ACT", postcode: "2609", lat: -35.3278, lng: 149.177 },
  { suburb: "Tuggeranong", city: "Canberra", state: "ACT", postcode: "2900", lat: -35.4244, lng: 149.0888 },

  // ── NT: Darwin & Regional ───────────────────────────────────────────────────
  { suburb: "Darwin", city: "Darwin", state: "NT", postcode: "0800", lat: -12.4634, lng: 130.8456 },
  { suburb: "Darwin Airport", city: "Darwin", state: "NT", postcode: "0812", lat: -12.4147, lng: 130.8767 },
  { suburb: "Casuarina", city: "Darwin", state: "NT", postcode: "0810", lat: -12.3752, lng: 130.8819 },
  { suburb: "Palmerston", city: "Palmerston", state: "NT", postcode: "0830", lat: -12.486, lng: 130.9833 },
  { suburb: "Alice Springs", city: "Alice Springs", state: "NT", postcode: "0870", lat: -23.698, lng: 133.8807 },
  { suburb: "Katherine", city: "Katherine", state: "NT", postcode: "0850", lat: -14.4652, lng: 132.2635 },
] as const;

export function normalizeLocationToken(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

export function normalizeAustralianState(raw: string | null | undefined): AustralianStateCode | null {
  if (!raw) return null;
  const key = normalizeLocationToken(raw);
  return STATE_NAME_TO_CODE[key] ?? null;
}

export function isValidAustralianState(state: string): state is AustralianStateCode {
  return normalizeAustralianState(state) !== null;
}

export function isValidAustralianPostcode(postcode: string): boolean {
  return /^[0-9]{4}$/.test(postcode.trim());
}

export function isPostcodeValidForState(postcode: string, state: string): boolean {
  if (!isValidAustralianPostcode(postcode)) return false;
  const code = normalizeAustralianState(state);
  if (!code) return false;
  const num = parseInt(postcode.trim(), 10);
  const info = AUSTRALIAN_STATES.find((s) => s.code === code);
  if (!info) return false;
  return info.postcodeRanges.some(([min, max]) => num >= min && num <= max);
}

export function dedupeServiceSuburbs(suburbs: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of suburbs) {
    const cleaned = item.trim().replace(/\s+/g, " ");
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

export function resolveSuburbEntry(
  suburbName: string,
  state?: string,
): AustralianSuburbEntry | undefined {
  const norm = normalizeLocationToken(suburbName);
  const stateCode = state ? normalizeAustralianState(state) : null;
  return AUSTRALIAN_SUBURBS.find(
    (entry) =>
      normalizeLocationToken(entry.suburb) === norm &&
      (!stateCode || entry.state === stateCode),
  );
}

export function searchAustralianSuburbs(
  query: string,
  options?: { state?: string; limit?: number },
): AustralianSuburbEntry[] {
  const limit = options?.limit ?? 12;
  const stateCode = options?.state ? normalizeAustralianState(options.state) : null;
  const q = normalizeLocationToken(query);

  const pool = stateCode
    ? AUSTRALIAN_SUBURBS.filter((s) => s.state === stateCode)
    : AUSTRALIAN_SUBURBS;

  if (!q) {
    return pool.slice(0, limit);
  }

  const scored: Array<{ entry: AustralianSuburbEntry; score: number }> = [];
  for (const entry of pool) {
    const suburbNorm = normalizeLocationToken(entry.suburb);
    const cityNorm = normalizeLocationToken(entry.city);
    const stateNorm = entry.state.toLowerCase();
    const combined = `${suburbNorm}, ${stateNorm} ${entry.postcode}`;

    let score = 0;
    if (suburbNorm === q || entry.postcode === q) {
      score = 100;
    } else if (suburbNorm.startsWith(q)) {
      score = 80;
    } else if (entry.postcode.startsWith(q)) {
      score = 75;
    } else if (suburbNorm.includes(q)) {
      score = 60;
    } else if (combined.includes(q)) {
      score = 50;
    } else if (cityNorm === q || cityNorm.startsWith(q)) {
      score = 40;
    } else if (stateNorm === q) {
      score = 25;
    }

    if (score > 0) {
      scored.push({ entry, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.entry.suburb.localeCompare(b.entry.suburb));
  return scored.slice(0, limit).map((s) => s.entry);
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearbySuburbs(
  suburbName: string,
  state?: string,
  limit = 8,
): AustralianSuburbEntry[] {
  const origin = resolveSuburbEntry(suburbName, state);
  if (!origin) return [];

  const seenNames = new Set<string>([normalizeLocationToken(origin.suburb)]);
  const candidates: Array<{ entry: AustralianSuburbEntry; km: number }> = [];

  for (const entry of AUSTRALIAN_SUBURBS) {
    if (entry.state !== origin.state) continue;
    const key = normalizeLocationToken(entry.suburb);
    if (seenNames.has(key)) continue;
    // Skip alias "St Marys" vs "Saint Marys" if same coordinates
    const km = haversineKm(origin.lat, origin.lng, entry.lat, entry.lng);
    if (km < 0.2) continue;
    seenNames.add(key);
    candidates.push({ entry, km });
  }

  candidates.sort((a, b) => a.km - b.km);
  return candidates.slice(0, limit).map((c) => c.entry);
}

export interface BranchLocationRecord {
  city?: string | null;
  state?: string | null;
  suburb?: string | null;
  postcode?: string | null;
  serviceSuburbs?: string[] | null;
}

/**
 * Authoritative branch location matching logic.
 * - Suburb selection strictly matches `branch.suburb` OR `branch.serviceSuburbs` (and does NOT match an entire city).
 * - Postcode selection matches `branch.postcode` OR the postcode of any suburb in `branch.serviceSuburbs`.
 * - City selection matches `branch.city` OR `branch.suburb` OR `branch.serviceSuburbs`.
 * - State selection matches `branch.state`.
 */
export function branchMatchesLocationSelection(
  branch: BranchLocationRecord,
  selection: LocationSelection,
): boolean {
  const branchState = normalizeAustralianState(branch.state);
  const branchCity = normalizeLocationToken(branch.city ?? "");
  const branchSuburb = normalizeLocationToken(branch.suburb ?? "");
  const branchPostcode = (branch.postcode ?? "").trim();
  const serviceSet = new Set(
    (branch.serviceSuburbs ?? []).map((s) => normalizeLocationToken(s)).filter(Boolean),
  );
  if (branchSuburb) {
    serviceSet.add(branchSuburb);
  }

  if (selection.state && branchState && selection.state !== branchState) {
    return false;
  }

  if (selection.type === "state") {
    return Boolean(selection.state && branchState === selection.state);
  }

  if (selection.type === "postcode" && selection.postcode) {
    const targetPc = selection.postcode.trim();
    if (branchPostcode === targetPc) return true;
    // Check if any selected service suburb has this postcode in the official list
    for (const s of serviceSet) {
      const entry = AUSTRALIAN_SUBURBS.find(
        (e) =>
          normalizeLocationToken(e.suburb) === s &&
          (!branchState || e.state === branchState),
      );
      if (entry?.postcode === targetPc) return true;
    }
    return false;
  }

  if (selection.type === "suburb" && selection.suburb) {
    const targetSuburb = normalizeLocationToken(selection.suburb);
    // Strict suburb matching: check authoritative suburb & service_suburbs ONLY.
    // Also handle "Saint X" <-> "St X" equivalence for Australian suburbs (e.g. Saint Marys / St Marys).
    const altTarget = targetSuburb.startsWith("saint ")
      ? `st ${targetSuburb.slice(6)}`
      : targetSuburb.startsWith("st ")
        ? `saint ${targetSuburb.slice(3)}`
        : null;

    if (serviceSet.has(targetSuburb) || (altTarget && serviceSet.has(altTarget))) {
      return true;
    }

    // Legacy branches without suburb or serviceSuburbs set: match ONLY if branch.city literally equals the suburb
    if (!branchSuburb && serviceSet.size === 0 && branchCity === targetSuburb) {
      return true;
    }
    return false;
  }

  if (selection.type === "city" && selection.city) {
    const targetCity = normalizeLocationToken(selection.city);
    return (
      branchCity === targetCity ||
      branchSuburb === targetCity ||
      serviceSet.has(targetCity)
    );
  }

  return false;
}

/**
 * Parse a free-text location string (e.g., "Saint Marys, NSW 2760", "2760", "Sydney", "St Clair")
 * into a structured LocationSelection for consistent filtering.
 */
export function parseLocationQuery(raw: string): LocationSelection | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;

  // 1. 4-digit Australian postcode
  if (isValidAustralianPostcode(cleaned)) {
    return {
      label: cleaned,
      type: "postcode",
      postcode: cleaned,
    };
  }

  // 2. State code or full state name
  const stateOnly = normalizeAustralianState(cleaned);
  if (stateOnly) {
    return {
      label: stateOnly,
      type: "state",
      state: stateOnly,
    };
  }

  // 3. Pattern "Suburb, STATE 2760" or "Suburb, STATE"
  const commaMatch = cleaned.match(/^([^,]+),\s*([A-Za-z]+)(?:\s+(\d{4}))?$/);
  if (commaMatch) {
    const namePart = commaMatch[1].trim();
    const statePart = normalizeAustralianState(commaMatch[2]);
    const postcodePart = commaMatch[3];
    const isMajorCity = statePart
      ? CITIES_BY_STATE[statePart].some(
          (c) => normalizeLocationToken(c) === normalizeLocationToken(namePart),
        )
      : false;

    if (isMajorCity && !postcodePart) {
      return {
        label: statePart ? `${namePart}, ${statePart}` : namePart,
        type: "city",
        city: namePart,
        state: statePart ?? undefined,
      };
    }

    return {
      label: cleaned,
      type: "suburb",
      suburb: namePart,
      state: statePart ?? undefined,
      postcode: postcodePart,
    };
  }

  // 4. Exact major city name
  const norm = normalizeLocationToken(cleaned);
  for (const [stateCode, cities] of Object.entries(CITIES_BY_STATE) as Array<
    [AustralianStateCode, readonly string[]]
  >) {
    const matchedCity = cities.find((c) => normalizeLocationToken(c) === norm);
    if (matchedCity) {
      return {
        label: `${matchedCity}, ${stateCode}`,
        type: "city",
        city: matchedCity,
        state: stateCode,
      };
    }
  }

  // 5. Known suburb name
  const knownSuburb = resolveSuburbEntry(cleaned);
  if (knownSuburb) {
    return {
      label: `${knownSuburb.suburb}, ${knownSuburb.state} ${knownSuburb.postcode}`,
      type: "suburb",
      suburb: knownSuburb.suburb,
      state: knownSuburb.state,
      postcode: knownSuburb.postcode,
    };
  }

  // 6. Default to suburb match so a specific unknown suburb never matches an entire city by mistake
  return {
    label: cleaned,
    type: "suburb",
    suburb: cleaned,
  };
}

export function buildLocationSuggestions(query: string, limit = 10): LocationSelection[] {
  const q = normalizeLocationToken(query);
  if (!q) return [];

  const results: LocationSelection[] = [];
  const seen = new Set<string>();

  const pushUnique = (sel: LocationSelection) => {
    const key = `${sel.type}:${normalizeLocationToken(sel.suburb ?? sel.city ?? sel.postcode ?? sel.state ?? "")}:${sel.state ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push(sel);
  };

  // Match states
  for (const s of AUSTRALIAN_STATES) {
    if (
      s.code.toLowerCase().startsWith(q) ||
      s.name.toLowerCase().includes(q)
    ) {
      pushUnique({
        label: `${s.name} (${s.code})`,
        type: "state",
        state: s.code,
      });
    }
  }

  // Match major cities
  for (const [stateCode, cities] of Object.entries(CITIES_BY_STATE) as Array<
    [AustralianStateCode, readonly string[]]
  >) {
    for (const city of cities) {
      if (normalizeLocationToken(city).includes(q)) {
        pushUnique({
          label: `${city}, ${stateCode}`,
          type: "city",
          city,
          state: stateCode,
        });
      }
    }
  }

  // Match suburbs & postcodes
  const suburbs = searchAustralianSuburbs(query, { limit: limit * 2 });
  for (const s of suburbs) {
    pushUnique({
      label: `${s.suburb}, ${s.state} ${s.postcode}`,
      type: "suburb",
      suburb: s.suburb,
      city: s.city,
      state: s.state,
      postcode: s.postcode,
    });
  }

  if (isValidAustralianPostcode(query)) {
    pushUnique({
      label: `Postcode ${query.trim()}`,
      type: "postcode",
      postcode: query.trim(),
    });
  }

  return results.slice(0, limit);
}
