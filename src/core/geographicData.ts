/**
 * Authoritative Geographic Reference Data for the State of Maharashtra.
 * Structured hierarchy: State (Maharashtra) ➔ 6 Divisions ➔ 36 Districts ➔ Representative Talukas & Facilities.
 * Aligned with Architecture.md §4, §10, PRD.md, and Maharashtra-Wide Healthcare Coverage Specs.
 */

export interface AdministrativeDivision {
  id: string;
  name: string;
  regionalName: string; // Konkan, Western Maharashtra, North Maharashtra, Marathwada, Vidarbha
  headquarters: string;
}

export interface DistrictReference {
  code: string; // Official 2-3 letter code e.g. 'PUN', 'RGD', 'NGP'
  name: string;
  divisionId: string;
  state: string;
  headquarters: string;
  talukas: string[];
}

export interface FacilitySeedRecord {
  id: string;
  name: string;
  type: 'sub_centre' | 'phc' | 'chc' | 'sub_district_hospital' | 'district_hospital';
  district: string;
  districtCode: string;
  taluka: string;
  village?: string;
  address?: string;
}

/**
 * 6 Official Administrative Divisions of Maharashtra.
 */
export const MAHARASHTRA_DIVISIONS: AdministrativeDivision[] = [
  { id: 'konkan', name: 'Konkan', regionalName: 'Konkan', headquarters: 'Thane' },
  { id: 'pune', name: 'Pune', regionalName: 'Western Maharashtra', headquarters: 'Pune' },
  { id: 'nashik', name: 'Nashik', regionalName: 'North Maharashtra', headquarters: 'Nashik' },
  { id: 'sambhajinagar', name: 'Chhatrapati Sambhajinagar', regionalName: 'Marathwada', headquarters: 'Chhatrapati Sambhajinagar' },
  { id: 'amravati', name: 'Amravati', regionalName: 'Western Vidarbha', headquarters: 'Amravati' },
  { id: 'nagpur', name: 'Nagpur', regionalName: 'Eastern Vidarbha', headquarters: 'Nagpur' },
];

/**
 * All 36 Official Districts of Maharashtra across the 6 Divisions.
 */
export const MAHARASHTRA_DISTRICTS: DistrictReference[] = [
  // --- 1. KONKAN DIVISION (7 Districts) ---
  {
    code: 'MMC',
    name: 'Mumbai City',
    divisionId: 'konkan',
    state: 'Maharashtra',
    headquarters: 'Mumbai',
    talukas: ['Mumbai City'],
  },
  {
    code: 'MSU',
    name: 'Mumbai Suburban',
    divisionId: 'konkan',
    state: 'Maharashtra',
    headquarters: 'Bandra',
    talukas: ['Andheri', 'Borivali', 'Kurla'],
  },
  {
    code: 'THA',
    name: 'Thane',
    divisionId: 'konkan',
    state: 'Maharashtra',
    headquarters: 'Thane',
    talukas: ['Thane', 'Kalyan', 'Murbad', 'Bhiwandi', 'Shahapur', 'Ulhasnagar', 'Ambarnath'],
  },
  {
    code: 'PAL',
    name: 'Palghar',
    divisionId: 'konkan',
    state: 'Maharashtra',
    headquarters: 'Palghar',
    talukas: ['Palghar', 'Vada', 'Vikramgad', 'Jawhar', 'Mokhada', 'Dahanu', 'Talasari', 'Vasai'],
  },
  {
    code: 'RGD',
    name: 'Raigad',
    divisionId: 'konkan',
    state: 'Maharashtra',
    headquarters: 'Alibag',
    talukas: ['Alibag', 'Karjat', 'Khalapur', 'Pen', 'Panvel', 'Uran', 'Roha', 'Mangaon', 'Mahad', 'Poladpur', 'Mhasla', 'Shrivardhan', 'Tala', 'Murud', 'Sudhagad'],
  },
  {
    code: 'RTG',
    name: 'Ratnagiri',
    divisionId: 'konkan',
    state: 'Maharashtra',
    headquarters: 'Ratnagiri',
    talukas: ['Ratnagiri', 'Chiplun', 'Guhagar', 'Dapoli', 'Mandangad', 'Khed', 'Sangameshwar', 'Lanja', 'Rajapur'],
  },
  {
    code: 'SND',
    name: 'Sindhudurg',
    divisionId: 'konkan',
    state: 'Maharashtra',
    headquarters: 'Oros',
    talukas: ['Kudal', 'Kankavli', 'Sawantwadi', 'Malvan', 'Vengurla', 'Devgad', 'Vaibhavwadi', 'Dodamarg'],
  },

  // --- 2. PUNE DIVISION / WESTERN MAHARASHTRA (5 Districts) ---
  {
    code: 'PUN',
    name: 'Pune',
    divisionId: 'pune',
    state: 'Maharashtra',
    headquarters: 'Pune',
    talukas: ['Haveli', 'Pune City', 'Khed', 'Baramati', 'Junnar', 'Shirur', 'Ambegaon', 'Maval', 'Mulshi', 'Daund', 'Purandar', 'Bhor', 'Velhe', 'Indapur'],
  },
  {
    code: 'SAT',
    name: 'Satara',
    divisionId: 'pune',
    state: 'Maharashtra',
    headquarters: 'Satara',
    talukas: ['Satara', 'Karad', 'Wai', 'Mahabaleshwar', 'Phaltan', 'Man', 'Khatav', 'Koregaon', 'Patan', 'Jaoli', 'Khandala'],
  },
  {
    code: 'SAN',
    name: 'Sangli',
    divisionId: 'pune',
    state: 'Maharashtra',
    headquarters: 'Sangli',
    talukas: ['Miraj', 'Tasgaon', 'Walwa (Islampur)', 'Shirala', 'Khanapur (Vita)', 'Atpadi', 'Jat', 'Kadegaon', 'Kavathe Mahankal', 'Palus'],
  },
  {
    code: 'KOL',
    name: 'Kolhapur',
    divisionId: 'pune',
    state: 'Maharashtra',
    headquarters: 'Kolhapur',
    talukas: ['Karvir', 'Panhala', 'Shahuwadi', 'Kagal', 'Hatkanangle', 'Shirol', 'Radhanagari', 'Gaganbawda', 'Bhudargad', 'Gadhinglaj', 'Chandgad', 'Ajara'],
  },
  {
    code: 'SOL',
    name: 'Solapur',
    divisionId: 'pune',
    state: 'Maharashtra',
    headquarters: 'Solapur',
    talukas: ['Solapur North', 'Solapur South', 'Barshi', 'Pandharpur', 'Sangole', 'Malshiras', 'Karmala', 'Madha', 'Mohol', 'Akkalkot', 'Mangalwedha'],
  },

  // --- 3. NASHIK DIVISION / NORTH MAHARASHTRA (5 Districts) ---
  {
    code: 'NSK',
    name: 'Nashik',
    divisionId: 'nashik',
    state: 'Maharashtra',
    headquarters: 'Nashik',
    talukas: ['Nashik', 'Sinnar', 'Igatpuri', 'Trimbakeshwar', 'Niphad', 'Yeola', 'Dindori', 'Peth', 'Kalwan', 'Surgana', 'Baglan (Satana)', 'Malegaon', 'Deola', 'Chandwad', 'Nandgaon'],
  },
  {
    code: 'AHM',
    name: 'Ahilyanagar (Ahmednagar)',
    divisionId: 'nashik',
    state: 'Maharashtra',
    headquarters: 'Ahilyanagar',
    talukas: ['Nagar', 'Rahata', 'Shirdi (Kopargaon)', 'Sangamner', 'Akole', 'Shrirampur', 'Nevasa', 'Shevgaon', 'Pathardi', 'Jamkhed', 'Karjat', 'Shrigonda', 'Parner', 'Rahuri'],
  },
  {
    code: 'DHU',
    name: 'Dhule',
    divisionId: 'nashik',
    state: 'Maharashtra',
    headquarters: 'Dhule',
    talukas: ['Dhule', 'Sakri', 'Sindkheda', 'Shirpur'],
  },
  {
    code: 'JAL',
    name: 'Jalgaon',
    divisionId: 'nashik',
    state: 'Maharashtra',
    headquarters: 'Jalgaon',
    talukas: ['Jalgaon', 'Bhusawal', 'Chalisgaon', 'Pachora', 'Jamner', 'Raver', 'Yawal', 'Amalner', 'Parola', 'Erandol', 'Chopda', 'Bhadgaon', 'Dharangaon', 'Bodwad', 'Muktainagar'],
  },
  {
    code: 'NDB',
    name: 'Nandurbar',
    divisionId: 'nashik',
    state: 'Maharashtra',
    headquarters: 'Nandurbar',
    talukas: ['Nandurbar', 'Shahada', 'Taloda', 'Akkalkuwa', 'Akrani (Dhadgaon)', 'Navapur'],
  },

  // --- 4. CHHATRAPATI SAMBHAJINAGAR DIVISION / MARATHWADA (8 Districts) ---
  {
    code: 'CSN',
    name: 'Chhatrapati Sambhajinagar',
    divisionId: 'sambhajinagar',
    state: 'Maharashtra',
    headquarters: 'Chhatrapati Sambhajinagar',
    talukas: ['Aurangabad', 'Kannad', 'Soegaon', 'Sillod', 'Phulambri', 'Khuldabad', 'Vaijapur', 'Gangapur', 'Paithan'],
  },
  {
    code: 'JLN',
    name: 'Jalna',
    divisionId: 'sambhajinagar',
    state: 'Maharashtra',
    headquarters: 'Jalna',
    talukas: ['Jalna', 'Bhokardan', 'Jafrabad', 'Badnapur', 'Ambad', 'Ghansawangi', 'Partur', 'Mantha'],
  },
  {
    code: 'PAR',
    name: 'Parbhani',
    divisionId: 'sambhajinagar',
    state: 'Maharashtra',
    headquarters: 'Parbhani',
    talukas: ['Parbhani', 'Gangakhed', 'Sonpeth', 'Pathri', 'Manwath', 'Palam', 'Selu', 'Jintur', 'Purna'],
  },
  {
    code: 'HIN',
    name: 'Hingoli',
    divisionId: 'sambhajinagar',
    state: 'Maharashtra',
    headquarters: 'Hingoli',
    talukas: ['Hingoli', 'Sengon', 'Kalamnuri', 'Basmath', 'Aundha Nagnath'],
  },
  {
    code: 'BEE',
    name: 'Beed',
    divisionId: 'sambhajinagar',
    state: 'Maharashtra',
    headquarters: 'Beed',
    talukas: ['Beed', 'Georai', 'Majalgaon', 'Ambejogai', 'Kaij', 'Parli', 'Patoda', 'Ashti', 'Shirur (Kasar)', 'Wadwani', 'Dharur'],
  },
  {
    code: 'NAN',
    name: 'Nanded',
    divisionId: 'sambhajinagar',
    state: 'Maharashtra',
    headquarters: 'Nanded',
    talukas: ['Nanded', 'Biloli', 'Mukhed', 'Kandhar', 'Loha', 'Hadgaon', 'Bhokar', 'Deglur', 'Kinwat', 'Mudkhed', 'Himayatnagar', 'Naigaon', 'Dharmabad', 'Mahur', 'Ardhapur', 'Umri'],
  },
  {
    code: 'DHA',
    name: 'Dharashiv (Osmanabad)',
    divisionId: 'sambhajinagar',
    state: 'Maharashtra',
    headquarters: 'Dharashiv',
    talukas: ['Osmanabad (Dharashiv)', 'Tuljapur', 'Bhum', 'Paranda', 'Washi', 'Kalamb', 'Lohara', 'Umarga'],
  },
  {
    code: 'LAT',
    name: 'Latur',
    divisionId: 'sambhajinagar',
    state: 'Maharashtra',
    headquarters: 'Latur',
    talukas: ['Latur', 'Ausa', 'Nilanga', 'Renapur', 'Chakur', 'Deoni', 'Shirur Anantpal', 'Ahmedpur', 'Jalkot', 'Udgir'],
  },

  // --- 5. AMRAVATI DIVISION / WESTERN VIDARBHA (5 Districts) ---
  {
    code: 'AMR',
    name: 'Amravati',
    divisionId: 'amravati',
    state: 'Maharashtra',
    headquarters: 'Amravati',
    talukas: ['Amravati', 'Achalpur', 'Chandurbazar', 'Morshi', 'Warud', 'Daryapur', 'Anjangaon Surji', 'Dharni', 'Chikhaldara', 'Nandgaon-Khandeshwar', 'Teosa', 'Chandur Railway', 'Dhamangaon Railway'],
  },
  {
    code: 'AKO',
    name: 'Akola',
    divisionId: 'amravati',
    state: 'Maharashtra',
    headquarters: 'Akola',
    talukas: ['Akola', 'Akot', 'Telhara', 'Balapur', 'Patur', 'Murtizapur', 'Barshitakli'],
  },
  {
    code: 'YAV',
    name: 'Yavatmal',
    divisionId: 'amravati',
    state: 'Maharashtra',
    headquarters: 'Yavatmal',
    talukas: ['Yavatmal', 'Pusad', 'Umarkhed', 'Digras', 'Arni', 'Darwha', 'Ghatanji', 'Kelapur (Pandharkawada)', 'Ralegaon', 'Wani', 'Maregaon', 'Zari Jamani', 'Kalamb', 'Babhulgaon', 'Ner', 'Mahagaon'],
  },
  {
    code: 'BUL',
    name: 'Buldhana',
    divisionId: 'amravati',
    state: 'Maharashtra',
    headquarters: 'Buldhana',
    talukas: ['Buldhana', 'Chikhli', 'Deulgaon Raja', 'Jalgaon Jamod', 'Sangrampur', 'Malkapur', 'Motala', 'Nandura', 'Khamgaon', 'Shegaon', 'Mehkar', 'Sindkhed Raja', 'Lonar'],
  },
  {
    code: 'WAS',
    name: 'Washim',
    divisionId: 'amravati',
    state: 'Maharashtra',
    headquarters: 'Washim',
    talukas: ['Washim', 'Malegaon', 'Risod', 'Mangrulpir', 'Karanja', 'Manora'],
  },

  // --- 6. NAGPUR DIVISION / EASTERN VIDARBHA (6 Districts) ---
  {
    code: 'NGP',
    name: 'Nagpur',
    divisionId: 'nagpur',
    state: 'Maharashtra',
    headquarters: 'Nagpur',
    talukas: ['Nagpur (Urban)', 'Nagpur (Rural)', 'Kamptee', 'Hingna', 'Katol', 'Narkhed', 'Savner', 'Kalameshwar', 'Ramtek', 'Parseoni', 'Mauda', 'Umred', 'Kuhi', 'Bhiwapur'],
  },
  {
    code: 'WRD',
    name: 'Wardha',
    divisionId: 'nagpur',
    state: 'Maharashtra',
    headquarters: 'Wardha',
    talukas: ['Wardha', 'Deoli', 'Seloo', 'Arvi', 'Ashti', 'Karanja', 'Hinganghat', 'Samudrapur'],
  },
  {
    code: 'BHA',
    name: 'Bhandara',
    divisionId: 'nagpur',
    state: 'Maharashtra',
    headquarters: 'Bhandara',
    talukas: ['Bhandara', 'Tumsar', 'Pauni', 'Mohadi', 'Sakoli', 'Lakhani', 'Lakhandur'],
  },
  {
    code: 'GON',
    name: 'Gondia',
    divisionId: 'nagpur',
    state: 'Maharashtra',
    headquarters: 'Gondia',
    talukas: ['Gondia', 'Tirora', 'Goregaon', 'Arjuni Morgaon', 'Deori', 'Amgaon', 'Salekasa', 'Sadak Arjuni'],
  },
  {
    code: 'CHA',
    name: 'Chandrapur',
    divisionId: 'nagpur',
    state: 'Maharashtra',
    headquarters: 'Chandrapur',
    talukas: ['Chandrapur', 'Warora', 'Bhadrawati', 'Chimur', 'Nagbhid', 'Sindewahi', 'Brahmapuri', 'Mul', 'Saoli', 'Gondpipri', 'Pombhurna', 'Ballarpur', 'Korpurna', 'Rajura', 'Jiwati'],
  },
  {
    code: 'GAD',
    name: 'Gadchiroli',
    divisionId: 'nagpur',
    state: 'Maharashtra',
    headquarters: 'Gadchiroli',
    talukas: ['Gadchiroli', 'Armori', 'Desaiganj (Wadsa)', 'Kurkheda', 'Korchi', 'Dhanora', 'Chamorshi', 'Mulchera', 'Etapalli', 'Bhamragad', 'Aheri', 'Sironcha'],
  },
];

/**
 * Representative Master Healthcare Facility Network covering all 6 regions of Maharashtra.
 */
export const STATEWIDE_MASTER_FACILITIES: FacilitySeedRecord[] = [
  // --- KONKAN (Raigad / Thane / Ratnagiri / Palghar) ---
  {
    id: 'fac_alibag_dh',
    name: 'Alibag District Civil Hospital',
    type: 'district_hospital',
    district: 'Raigad',
    districtCode: 'RGD',
    taluka: 'Alibag',
  },
  {
    id: 'fac_karjat_sdh',
    name: 'Karjat Sub-District Hospital',
    type: 'sub_district_hospital',
    district: 'Raigad',
    districtCode: 'RGD',
    taluka: 'Karjat',
  },
  {
    id: 'fac_kashele_chc',
    name: 'Kashele Community Health Centre',
    type: 'chc',
    district: 'Raigad',
    districtCode: 'RGD',
    taluka: 'Karjat',
  },
  {
    id: 'fac_khandas_phc',
    name: 'Khandas Primary Health Centre',
    type: 'phc',
    district: 'Raigad',
    districtCode: 'RGD',
    taluka: 'Karjat',
  },
  {
    id: 'fac_shivajinagar_sc',
    name: 'Shivajinagar Sub-Centre',
    type: 'sub_centre',
    district: 'Raigad',
    districtCode: 'RGD',
    taluka: 'Karjat',
  },
  {
    id: 'fac_ratnagiri_dh',
    name: 'Ratnagiri District Civil Hospital',
    type: 'district_hospital',
    district: 'Ratnagiri',
    districtCode: 'RTG',
    taluka: 'Ratnagiri',
  },
  {
    id: 'fac_chiplun_sdh',
    name: 'Chiplun Sub-District Hospital',
    type: 'sub_district_hospital',
    district: 'Ratnagiri',
    districtCode: 'RTG',
    taluka: 'Chiplun',
  },
  {
    id: 'fac_palghar_dh',
    name: 'Palghar District Hospital',
    type: 'district_hospital',
    district: 'Palghar',
    districtCode: 'PAL',
    taluka: 'Palghar',
  },
  {
    id: 'fac_jawhar_sdh',
    name: 'Jawhar Tribal Sub-District Hospital',
    type: 'sub_district_hospital',
    district: 'Palghar',
    districtCode: 'PAL',
    taluka: 'Jawhar',
  },

  // --- WESTERN MAHARASHTRA / PUNE (Pune / Satara / Kolhapur) ---
  {
    id: 'fac_pune_sassoon_dh',
    name: 'Sassoon General Hospital & Medical College',
    type: 'district_hospital',
    district: 'Pune',
    districtCode: 'PUN',
    taluka: 'Pune City',
  },
  {
    id: 'fac_baramati_sdh',
    name: 'Baramati Sub-District Hospital',
    type: 'sub_district_hospital',
    district: 'Pune',
    districtCode: 'PUN',
    taluka: 'Baramati',
  },
  {
    id: 'fac_junnar_chc',
    name: 'Junnar Rural Hospital (CHC)',
    type: 'chc',
    district: 'Pune',
    districtCode: 'PUN',
    taluka: 'Junnar',
  },
  {
    id: 'fac_narayangaon_phc',
    name: 'Narayangaon Primary Health Centre',
    type: 'phc',
    district: 'Pune',
    districtCode: 'PUN',
    taluka: 'Junnar',
  },
  {
    id: 'fac_satara_dh',
    name: 'Satara District Civil Hospital',
    type: 'district_hospital',
    district: 'Satara',
    districtCode: 'SAT',
    taluka: 'Satara',
  },
  {
    id: 'fac_kolhapur_cpr_dh',
    name: 'Chhatrapati Pramila Raje (CPR) Civil Hospital',
    type: 'district_hospital',
    district: 'Kolhapur',
    districtCode: 'KOL',
    taluka: 'Karvir',
  },

  // --- NORTH MAHARASHTRA / NASHIK (Nashik / Ahilyanagar / Nandurbar) ---
  {
    id: 'fac_nashik_dh',
    name: 'Nashik District Civil Hospital',
    type: 'district_hospital',
    district: 'Nashik',
    districtCode: 'NSK',
    taluka: 'Nashik',
  },
  {
    id: 'fac_malegaon_sdh',
    name: 'Malegaon General Sub-District Hospital',
    type: 'sub_district_hospital',
    district: 'Nashik',
    districtCode: 'NSK',
    taluka: 'Malegaon',
  },
  {
    id: 'fac_ahilyanagar_dh',
    name: 'Ahilyanagar District Civil Hospital',
    type: 'district_hospital',
    district: 'Ahilyanagar (Ahmednagar)',
    districtCode: 'AHM',
    taluka: 'Nagar',
  },
  {
    id: 'fac_nandurbar_dh',
    name: 'Nandurbar District Civil Hospital',
    type: 'district_hospital',
    district: 'Nandurbar',
    districtCode: 'NDB',
    taluka: 'Nandurbar',
  },

  // --- MARATHWADA (Chhatrapati Sambhajinagar / Nanded / Latur) ---
  {
    id: 'fac_csn_gh_dh',
    name: 'Government Medical College & Hospital (GMCH)',
    type: 'district_hospital',
    district: 'Chhatrapati Sambhajinagar',
    districtCode: 'CSN',
    taluka: 'Aurangabad',
  },
  {
    id: 'fac_vaijapur_sdh',
    name: 'Vaijapur Sub-District Hospital',
    type: 'sub_district_hospital',
    district: 'Chhatrapati Sambhajinagar',
    districtCode: 'CSN',
    taluka: 'Vaijapur',
  },
  {
    id: 'fac_nanded_dh',
    name: 'Dr. Shankarrao Chavan Government Hospital (DH)',
    type: 'district_hospital',
    district: 'Nanded',
    districtCode: 'NAN',
    taluka: 'Nanded',
  },
  {
    id: 'fac_latur_dh',
    name: 'Vilasrao Deshmukh GMCH & Civil Hospital',
    type: 'district_hospital',
    district: 'Latur',
    districtCode: 'LAT',
    taluka: 'Latur',
  },

  // --- VIDARBHA (Nagpur / Amravati / Gadchiroli) ---
  {
    id: 'fac_nagpur_gmch_dh',
    name: 'Nagpur Government Medical College & Hospital',
    type: 'district_hospital',
    district: 'Nagpur',
    districtCode: 'NGP',
    taluka: 'Nagpur (Urban)',
  },
  {
    id: 'fac_ramtek_sdh',
    name: 'Ramtek Sub-District Hospital',
    type: 'sub_district_hospital',
    district: 'Nagpur',
    districtCode: 'NGP',
    taluka: 'Ramtek',
  },
  {
    id: 'fac_amravati_irwin_dh',
    name: 'Irwin District General Hospital',
    type: 'district_hospital',
    district: 'Amravati',
    districtCode: 'AMR',
    taluka: 'Amravati',
  },
  {
    id: 'fac_gadchiroli_dh',
    name: 'Gadchiroli District Civil Hospital',
    type: 'district_hospital',
    district: 'Gadchiroli',
    districtCode: 'GAD',
    taluka: 'Gadchiroli',
  },
  {
    id: 'fac_aheri_sdh',
    name: 'Aheri Tribal Sub-District Hospital',
    type: 'sub_district_hospital',
    district: 'Gadchiroli',
    districtCode: 'GAD',
    taluka: 'Aheri',
  },
];

/**
 * Authoritative Representative Localities & Villages across Maharashtra Blocks.
 */
export const MAHARASHTRA_VILLAGES_BY_TALUKA: Record<string, string[]> = {
  // Raigad
  'Karjat': ['Shivajinagar', 'Kashele', 'Khandas', 'Bhivpuri', 'Neral', 'Pinglas', 'Vangani', 'Pashane', 'Posari', 'Kadav'],
  'Alibag': ['Varsoli', 'Nagaon', 'Kihim', 'Chaul', 'Revdanda', 'Akshi', 'Thal', 'Kurul', 'Poynad', 'Khandale'],
  'Panvel': ['New Panvel', 'Khanda Colony', 'Taloja', 'Kalamboli', 'Kamothe', 'Karanjade', 'Dapoli', 'Wavanje', 'Palaspe'],
  'Pen': ['Pen Rural', 'Antora', 'Kandale', 'Hamrapur', 'Ransai', 'Vadkhal', 'Dharamtar', 'Borgaon'],
  'Khalapur': ['Khopoli', 'Chowk', 'Honad', 'Sajgaon', 'Tambati', 'Vavoshi', 'Wasambe', 'Khalapur Rural'],
  'Mahad': ['Mahad Rural', 'Birwadi', 'Nate', 'Gandharpale', 'Kambre', 'Varandh', 'Raigadwadi'],

  // Pune
  'Pune City': ['Shivajinagar', 'Kothrud', 'Swargate', 'Aundh', 'Hadapsar', 'Yerawada', 'Bibwewadi', 'Camp'],
  'Haveli': ['Wagholi', 'Manchar', 'Uruli Kanchan', 'Loni Kalbhor', 'Khadakwasla', 'Dhayari', 'Nanded City'],
  'Baramati': ['Baramati Rural', 'Malegaon Budruk', 'Someshwar', 'Karkhel', 'Morgaon', 'Supa', 'Undawadi'],
  'Junnar': ['Junnar Rural', 'Narayangaon', 'Alephata', 'Otur', 'Ghodegaon', 'Dingore', 'Aptale'],
  'Khed': ['Chakan', 'Rajgurunagar', 'Alandi', 'Waki', 'Khadki', 'Pait', 'Shelgaon'],

  // Thane & Mumbai
  'Thane': ['Naupada', 'Kopri', 'Vartak Nagar', 'Majiwada', 'Ghodbunder', 'Kalwa', 'Mumbra', 'Kausa'],
  'Kalyan': ['Kalyan City', 'Dombivli', 'Titwala', 'Mohone', 'Kalyan Rural', 'Ganeshnagar', 'Ambivli'],
  'Andheri': ['Andheri East', 'Andheri West', 'Marol', 'Saki Naka', 'Juhu', 'Versova', 'Lokhandwala'],
  'Kurla': ['Kurla East', 'Kurla West', 'Chembur', 'Ghatkopar', 'Chunabhatti', 'Tilak Nagar'],

  // Palghar
  'Palghar': ['Palghar Rural', 'Kelwa', 'Manor', 'Satpati', 'Boisar', 'Saphale', 'Tarapur'],
  'Jawhar': ['Jawhar Rural', 'Dabhosa', 'Nyhale', 'Akurde', 'Khadkhad', 'Pathardi'],
  'Dahanu': ['Dahanu Coastal', 'Gholvad', 'Bordi', 'Kasa', 'Vangaon', 'Chinchani'],

  // Nashik
  'Nashik': ['Panchavati', 'Satpur', 'Ambad', 'CIDCO', 'Nashik Road', 'Deolali', 'Mhasrul', 'Gangapur'],
  'Malegaon': ['Malegaon Camp', 'Sayane', 'Dabhadi', 'Ravalgon', 'Tehare', 'Saundane'],
  'Sinnar': ['Sinnar Rural', 'Musalgaon', 'Pangri', 'Wavi', 'Dodi Budruk', 'Dubere'],

  // Chhatrapati Sambhajinagar
  'Aurangabad': ['CIDCO', 'Waluj', 'Chikalthana', 'Cantonment', 'Harsul', 'Padegaon', 'Shendra'],
  'Paithan': ['Paithan Rural', 'Pimpalwadi', 'Bidkin', 'Balepir', 'Dhakephal', 'Navgaon'],

  // Nagpur
  'Nagpur (Urban)': ['Sitabuldi', 'Dharampeth', 'Mahal', 'Sadar', 'Itwari', 'Manewada', 'Trimurti Nagar'],
  'Nagpur (Rural)': ['Wadi', 'Hingna Rural', 'Besa', 'Pipla', 'Godhani', 'Koradi'],

  // Kolhapur
  'Karvir': ['Rajarampuri', 'Shahupuri', 'Tarabai Park', 'Uchgaon', 'Gandhinagar', 'Kalamba'],
};

/**
 * Retrieve representative villages/localities for a specific taluka.
 */
export function getVillagesForTaluka(_districtName: string, talukaName: string): string[] {
  const cleanTaluka = (talukaName || '').trim();
  if (MAHARASHTRA_VILLAGES_BY_TALUKA[cleanTaluka]) {
    return MAHARASHTRA_VILLAGES_BY_TALUKA[cleanTaluka];
  }

  // Fallback defaults for unlisted talukas
  return [`${cleanTaluka} Gaothan`, `${cleanTaluka} Rural`, `${cleanTaluka} Central`, `${cleanTaluka} East`, `${cleanTaluka} West`];
}

/**
 * Strict validator for Maharashtra Geographic Hierarchy (District -> Taluka -> Village).
 */
export function validateMaharashtraHierarchy(
  districtName: string,
  talukaName: string,
  villageName?: string
): { valid: boolean; error?: string } {
  const cleanDist = (districtName || '').trim().toLowerCase();
  const cleanTal = (talukaName || '').trim().toLowerCase();

  // 1. Validate District
  const district = MAHARASHTRA_DISTRICTS.find(
    (d) =>
      d.name.toLowerCase() === cleanDist ||
      d.code.toLowerCase() === cleanDist ||
      d.name.toLowerCase().includes(cleanDist)
  );

  if (!district) {
    return { valid: false, error: `District "${districtName}" is not a recognized Maharashtra district.` };
  }

  // 2. Validate Taluka belongs to District
  const matchingTaluka = district.talukas.find(
    (t) => t.toLowerCase() === cleanTal || cleanTal.includes(t.toLowerCase()) || t.toLowerCase().includes(cleanTal)
  );

  if (!matchingTaluka) {
    return {
      valid: false,
      error: `Taluka "${talukaName}" does not belong to district "${district.name}". Valid talukas: ${district.talukas.slice(0, 5).join(', ')}...`,
    };
  }

  // 3. Validate Village is non-empty if provided
  if (villageName !== undefined && !villageName.trim()) {
    return { valid: false, error: 'Village or locality name cannot be empty.' };
  }

  return { valid: true };
}

