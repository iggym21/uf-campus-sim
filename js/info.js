// Short notes on well-known buildings and places, shown when you tap the place card. Kept
// brief; library hours change through the year, so they link to the library's own site.
const LIB = 'https://uflib.ufl.edu/';

export const INFO = [
  { re: /^Century Tower/i, title: 'Century Tower', about: 'A 157-foot brick tower finished in the 1950s to mark 100 years since the university was founded, and to remember students who died in the two world wars. The carillon at the top has 61 bells and plays through the day.' },
  { re: /^Ben Hill Griffin Stadium/i, title: 'Ben Hill Griffin Stadium', about: 'Home of Gators football since 1930, known as The Swamp. It seats more than 88,000 people. Statues of the three Heisman Trophy winners, Steve Spurrier, Danny Wuerffel and Tim Tebow, stand on the west side.' },
  { re: /^Exactech Arena/i, title: "Exactech Arena at the Stephen C. O'Connell Center", about: "Basketball, volleyball, gymnastics, swimming and big events under one roof. Most people call it the O'Dome. It opened in 1980 and was rebuilt inside in 2016." },
  { re: /^Marston/i, title: 'Marston Science Library', about: 'The main library for science, engineering and agriculture, and one of the busiest study spots on campus. The yellow beams outside are a sculpture called Alachua, better known as the French Fries.', hours: LIB },
  { re: /^Library West/i, title: 'Library West', about: 'The humanities, social science and business library, on the north side of the Plaza of the Americas. Upper floors get quieter as you go up.', hours: LIB },
  { re: /^Smathers Library/i, title: 'Smathers Library', about: "The university's first library building, from the 1920s, also called Library East. It holds the special collections, and its grand reading room is worth a look.", hours: LIB },
  { re: /^Turlington Hall/i, title: 'Turlington Hall', about: 'Classrooms and offices for the College of Liberal Arts and Sciences. Turlington Plaza outside is where clubs hand out flyers between classes, next to the big rock everyone calls The Potato.' },
  { re: /^J\. Wayne Reitz Union/i, title: 'J. Wayne Reitz Union', about: "The student union: food, study space, a game room with bowling, a hotel, and offices for student clubs. It opened in 1967, was expanded in 2016, and is named for the university's fifth president." },
  { re: /^University Auditorium/i, title: 'University Auditorium', about: 'A 1920s concert hall beside Century Tower, known for its arched timber ceiling and the Andrew Anderson Memorial Organ.' },
  { re: /^Malachowsky Hall/i, title: 'Malachowsky Hall', about: 'Opened in 2023 for data science and information technology. Computer science, engineering, medicine and pharmacy share the building, and there is study space on most floors.' },
  { re: /^Newell Hall/i, title: 'Newell Hall', about: 'One of the oldest buildings on campus, turned into a student study commons in 2017.' },
  { re: /^The Hub$/i, title: 'The Hub', about: 'The UFIT Help Desk and the International Center are here, with coffee and seating. Many bus routes stop right outside.' },
  { re: /^Criser Hall/i, title: 'Criser Hall', about: 'Registrar, tuition payments and financial aid. Go here when something is wrong with your account.' },
  { re: /^Tigert Hall/i, title: 'Tigert Hall', about: "The main administration building, with the president's office, facing SW 13th Street." },
  { re: /^Norman Hall/i, title: 'Norman Hall', about: 'Home of the College of Education, east of SW 13th Street. It opened in the 1930s as the P.K. Yonge laboratory school.' },
  { re: /^(Buckman|Thomas) Hall/i, title: 'Buckman and Thomas Halls', about: 'The first two buildings on campus, from 1906. At the start they held almost the whole university; today they are residence halls.' },
  { re: /^Heavener Hall/i, title: 'Heavener Hall', about: 'Undergraduate business classes, advising and study rooms, on the corner of University Avenue and 13th Street.' },
  { re: /^Student Recreation/i, title: 'Student Recreation & Fitness Center', about: 'The gym in the middle of campus, near the stadium. Weights, courts and classes. Bring your Gator 1 ID.' },
  { re: /^Southwest Recreation/i, title: 'Southwest Recreation Center', about: 'The biggest gym on campus, usually called Southwest Rec, with courts, a climbing wall and fields next door. The Campus Connector buses run here.' },
  { re: /^Bat House/i, title: 'UF Bat Houses', about: 'Hundreds of thousands of bats live in these raised houses, among the largest occupied bat houses in the world. On warm, dry evenings they stream out soon after sunset. The best view is from across Museum Road.' },
  { re: /^Baughman Center/i, title: 'Baughman Center', about: 'A small wood and glass chapel on the edge of Lake Alice, open to all faiths. A calm place to sit.' },
  { re: /^Harn Museum/i, title: 'Harn Museum of Art', about: 'Art museum in the Cultural Plaza with free admission, gardens and a cafe.' },
  { re: /^(Powell Hall|Florida Museum)/i, title: 'Florida Museum of Natural History', about: 'Fossils, Florida habitats and, for an extra ticket, the Butterfly Rainforest.' },
  { re: /^Phillips Center/i, title: 'Phillips Center for the Performing Arts', about: 'Touring shows, concerts and dance in the Cultural Plaza. Students often get cheaper tickets.' },
  { re: /^Plaza of the Americas/i, title: 'Plaza of the Americas', about: 'The big lawn under live oaks between the libraries and the Auditorium. Hammocks, protests, frisbee, and Krishna Lunch on class days.' },
  { re: /Lake Alice/i, title: 'Lake Alice', about: 'A wildlife area in the middle of campus with a boardwalk and trails. Alligators live here: keep well back and never feed them.' },
];

export function infoFor(name) {
  if (!name) return null;
  return INFO.find((i) => i.re.test(name)) || null;
}
