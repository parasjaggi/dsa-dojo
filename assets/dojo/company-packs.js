/* Company packs: pick a company, get its commonly asked coding, system design, LLD, Java and behavioural questions as a short plan.
   Sources: Hello Interview community reports (first rows visible without Premium, with report counts), Interview Prep DB (Lodely),
   and public interview write-ups. Every note and hint is written in our own words. Loaded after the main script.
   Item links: b:<bank id> · lc:<leetcode slug> · sd:<system design problem id> · hi:<Hello Interview slug> · dp:<LLD problem id>. */
const PACK_SRC={hi:'Hello Interview reports',lod:'Interview Prep DB',web:'interview write-ups',core:'core pick'};
const PACKS=[
 {id:'google',name:'Google',mark:'G',
  loop:'Usually 4 to 5 rounds: mostly coding (medium to hard, clean code and complexity out loud), one system design at L4/L5, and a Googleyness and leadership round. No separate machine coding round.',
  focus:['Graphs, DP and trees come up most; expect a follow-up that changes the constraints.','Talk through brute force first, then optimise; interviewers grade communication and testing.','System design favours clear APIs, back-of-the-envelope numbers and trade-offs.'],
  dsa:[['HTTP route matching for a web framework','','Trie of path segments; a node can hold a literal, a :param child and a * wildcard. Match segment by segment, prefer literal over param over wildcard.','hi:11'],
   ['On-call rotation schedule','','Sort shift boundaries and sweep through time, keeping the set of people on call; merge adjacent ranges with the same set.','hi:2'],
   ['Find maximal uncovered ranges (LC 2655)','lc:find-maximal-uncovered-ranges','Sort intervals, sweep with a pointer to the first uncovered index, emit gaps.','hi:2'],
   ['Swap adjacent in LR string (LC 777)','lc:swap-adjacent-in-lr-string','Remove X: the L/R sequences must match; each L can only move left, each R only right.','hi:2'],
   ['Insert, delete, getRandom in O(1)','lc:insert-delete-getrandom-o1','Array plus map of value to index; delete by swapping with the last element.','lod'],
   ['Merge intervals','lc:merge-intervals','Sort by start, extend the last merged interval while it overlaps.','lod'],
   ['Largest rectangle in a histogram','b:73','','lod'],
   ['Word ladder','b:140','','core'],['Alien dictionary','b:129','','core'],['Median of two sorted arrays','b:30','','core'],['Edit distance','b:162','','core']],
  sd:[['Design Uber','sd:ride-hailing hi:problem-breakdowns/uber','hi:4'],['Personalised news feed','sd:news-feed hi:problem-breakdowns/fb-news-feed','lod'],['Distributed file system','sd:file-storage hi:problem-breakdowns/dropbox','lod'],['Load balancer / cache controller','sd:api-gateway','lod'],['Pub-sub with replay','sd:distributed-queue hi:deep-dives/kafka','lod'],['Typeahead search','sd:search-autocomplete','core']],
  lld:[['LRU cache','dp:lru-cache','core'],['Snapshot key-value store','dp:kv-store-lld','core']],
  jv:['jv-hashmap','jv-coll','jv-streams','jv-cf'],
  beh:['Tell me about a time you had to communicate a change in direction people disliked.','How did you motivate a team or teammate with low morale?','A time you disagreed with a technical decision: what did you do?']},
 {id:'microsoft',name:'Microsoft',mark:'M',
  loop:'Usually 4 to 5 rounds of coding and design, often with an "as appropriate" final round with a senior manager. LLD and OOP design come up more than at many big tech companies.',
  focus:['Trees and linked lists are favourites; write clean, tested code.','Expect an OOP/LLD question (booking, parking, file system).','System design at SDE II: storage, scaling and API shape.'],
  dsa:[['API rate limiter (coding)','','Sliding window log or token bucket per client; a deque of timestamps or a counter with refill time.','hi:3'],
   ['Populating next right pointers','lc:populating-next-right-pointers-in-each-node-ii','Level by level with a dummy head per level, O(1) extra space.','lod'],
   ['Reorder list','lc:reorder-list','Find middle, reverse second half, weave.','lod'],['Top K frequent elements','lc:top-k-frequent-elements','Count, then bucket sort by frequency or a size-k heap.','lod'],
   ['Wildcard matching','b:163','','lod'],['Merge intervals','lc:merge-intervals','Sort by start and merge.','lod'],['Minimum transactions to settle debts','lc:optimal-account-balancing','Net balances, then backtrack settling the first non-zero with an opposite sign.','lod'],
   ['Serialize and deserialize a binary tree','b:107','','core'],['LCA in a binary tree','b:102','','core'],['Clone a list with random pointers','b:63','','core']],
  sd:[['Storage for a ChatGPT-like app','sd:chat-history-store','hi:1'],['Distributed file system','sd:file-storage hi:problem-breakdowns/dropbox','lod'],['Order-confirmation email service','sd:notification-service','lod'],['Ticketing with concurrent purchases','sd:ticket-booking hi:problem-breakdowns/ticketmaster','lod'],['Secrets vault / config service','sd:config-service','lod']],
  lld:[['Flight ticket booking','dp:event-booking','hi:1'],['Parking lot','dp:parking-lot','lod'],['In-memory file system','dp:file-system','core']],
  jv:['jv-exc','jv-generics','jv-di','jv-rest'],
  beh:['Tell me about a project you are proud of and your exact part in it.','A time you learned something new quickly to deliver.','A time a customer or partner team was unhappy: what did you change?']},
 {id:'meta',name:'Meta',mark:'Me',
  loop:'Coding rounds expect two problems in about 40 minutes, so speed matters; one system design (product design for some roles) and a behavioural round. An AI-assisted coding round is now reported too.',
  focus:['Practise medium problems fast: arrays, strings, hashing, trees, graphs.','Design favourites: leaderboards, feeds, live comments, messaging.','Behavioural focuses on conflict, impact and growth.'],
  dsa:[['Maximise unique characters from a word list (AI-assisted)','lc:maximum-length-of-a-concatenated-string-with-unique-characters','Backtrack over words, keep a 26-bit mask, skip words that clash or repeat letters.','hi:67'],
   ['Insert into a sorted circular linked list','lc:insert-into-a-sorted-circular-linked-list','Walk until prev ≤ x ≤ next, or at the max→min wrap insert if x is a new max or min.','hi:6'],
   ['Valid parentheses','b:81','','lod'],['Two sum','b:13','','lod'],['Merge intervals','lc:merge-intervals','Sort and merge.','lod'],['Move zeroes','lc:move-zeroes','Write pointer for non-zeros, fill the rest with zeros.','lod'],
   ['Insert, delete, getRandom in O(1)','lc:insert-delete-getrandom-o1','Array plus index map.','lod'],['Encode and decode strings','lc:encode-and-decode-strings','Length prefix each string: "5#hello".','lod'],
   ['Vertical order traversal','b:99','','core'],['Number of islands','b:119','','core'],['Minimum window substring','b:36','','core']],
  sd:[['Online game leaderboard','sd:leaderboard','hi:131'],['Places recommendation app','sd:proximity-service hi:problem-breakdowns/yelp','hi:2'],['Personalised news feed','sd:news-feed hi:problem-breakdowns/fb-news-feed','lod'],['Live comments','sd:live-comments hi:problem-breakdowns/fb-live-comments','lod'],['Chat (Messenger)','sd:chat-app hi:problem-breakdowns/whatsapp','core'],['Post search','sd:twitter-search hi:problem-breakdowns/fb-post-search','core']],
  lld:[],
  jv:['jv-coll','jv-streams','jv-retry'],
  beh:['How do you use AI tools responsibly in your work?','Tell me about a conflict with a teammate and how it ended.','The most impactful thing you shipped in the last year.']},
 {id:'uber',name:'Uber',mark:'U',
  loop:'Coding, a depth-in-specialisation round on your own projects, system design, and a collaboration/behavioural round. Machine coding or LLD appears for some teams in India.',
  focus:['Graphs, heaps, intervals and DP.','Geo and real-time systems: heatmaps, surge, matching, tracking.','Be ready to go deep on one system you built.'],
  dsa:[['Meeting room scheduler (AI-assisted)','lc:meeting-rooms-ii','Sort starts and ends, or a min-heap of end times; rooms = max overlap.','hi:1'],
   ['LRU cache','b:78','','hi:1'],['Letter combinations of a phone number','b:42','','lod'],['Longest subarray with max − min ≤ limit','lc:longest-continuous-subarray-with-absolute-diff-less-than-or-equal-to-limit','Sliding window with a max-deque and a min-deque.','lod'],
   ['Optimal strategy for a coin game','lc:predict-the-winner','Interval DP on the score difference.','lod'],['Cheapest flights within K stops','b:137','','core'],['Dijkstra','b:135','','core'],['Find median from a data stream','b:92','','core']],
  sd:[['Driver heatmap','sd:driver-heatmap','hi:44'],['Design Uber (ride matching)','sd:ride-hailing hi:problem-breakdowns/uber','core'],['Surge pricing computation','sd:driver-heatmap','lod'],['Truck or driver tracking','sd:google-maps','lod'],['Messaging platform','sd:chat-app hi:problem-breakdowns/whatsapp','lod']],
  lld:[['Parking lot management','dp:parking-lot','hi:1'],['Ride sharing (LLD)','dp:ride-sharing-lld','core']],
  jv:['jv-pools','jv-cf','jv-contend','jv-retry'],
  beh:['Describe an innovative project you started or joined.','A time you made a decision with incomplete data.','How did you handle an on-call incident you owned?']},
 {id:'atlassian',name:'Atlassian',mark:'At',
  loop:'Coding (often practical, runnable), a code design / LLD round, system design, and a values round that weighs heavily. Leadership/management round at senior levels.',
  focus:['Practical coding: parse, count, rank, with clean classes.','Web crawler is the most reported design.','Prepare stories for each Atlassian value.'],
  dsa:[['Merge intervals','lc:merge-intervals','Sort by start, merge overlaps.','hi:3'],['Ballot / vote counting with tie-breaks','','Count votes with weights by rank, then sort by points and break ties by who reached the score first.','lod'],
   ['Company hierarchy (closest common group)','','Build parent links; LCA of employees in a tree of groups.','lod'],['Tennis club / court booking','','Sort bookings by start, assign the court that freed earliest (min-heap), add maintenance gaps.','lod'],
   ['File system size by collection','','Map files to collections, sum sizes, then top-K with a heap.','lod'],['Top K frequent elements','lc:top-k-frequent-elements','Bucket sort or heap.','core'],['Implement a rate limiter','dp:rate-limiter-lld','','core']],
  sd:[['Web crawler','sd:web-crawler hi:problem-breakdowns/web-crawler','hi:42'],['Design Slack','sd:chat-app hi:problem-breakdowns/whatsapp','lod'],['Project status agent / Jira notifications','sd:notification-service','hi:2'],['Tagging service across products','sd:twitter-search','core']],
  lld:[['Task manager (Jira / Trello)','dp:task-manager','core'],['Snake and ladder','dp:snake-ladder','core'],['Rate limiter (LLD)','dp:rate-limiter-lld','core']],
  jv:['jv-di','jv-mvc','jv-jpa','jv-rest'],
  beh:['Discuss your most impactful project and your role.','A time you put the customer first when it was inconvenient.','When did you openly share bad news early?']},
 {id:'salesforce',name:'Salesforce',mark:'Sf',
  loop:'Coding rounds (data structures, caches), a design round (often LLD-flavoured, such as a logging framework), and hiring manager plus behavioural.',
  focus:['Caches (LRU/LFU), strings and DP.','Multi-threaded LLD: logging, job scheduler.','Multi-tenant thinking helps in design.'],
  dsa:[['LFU cache','b:79','','hi:7'],['Merge intervals','lc:merge-intervals','Sort and merge.','hi:2'],['Longest substring without repeating characters','b:31','','lod'],['Group anagrams','lc:group-anagrams','Key by sorted word or letter counts.','lod'],
   ['House robber','b:148','','lod'],['Valid parentheses','b:81','','lod'],['Print all primes till N','b:179','','lod'],['Palindrome with at most one swap','','Count mismatched pairs; 0 or 2 mismatches that swap into each other can work.','lod']],
  sd:[['URL shortener','sd:url-shortener hi:problem-breakdowns/bitly','hi:2'],['Distributed job scheduler','sd:job-scheduler hi:problem-breakdowns/job-scheduler','lod'],['Ticketing with concurrent purchases','sd:ticket-booking hi:problem-breakdowns/ticketmaster','lod'],['Price tracker','sd:web-crawler hi:problem-breakdowns/camelcamelcamel','lod'],['Analytics platform','sd:analytics-dashboard','lod']],
  lld:[['Multi-threaded logging framework','dp:logger','hi:1'],['LRU cache','dp:lru-cache','core']],
  jv:['jv-pools','jv-aop','jv-tx','jv-btree'],
  beh:['Tell me about your most challenging project.','A time you handled competing priorities from two stakeholders.','How do you make sure your code is safe for many tenants?']},
 {id:'walmart',name:'Walmart',mark:'W',
  loop:'Coding rounds on common patterns, a system design or LLD round, and a hiring manager round. Walmart Global Tech India hires SDE II/III heavily for backend.',
  focus:['Standard medium DSA: arrays, strings, DP, graphs.','Retail designs: inventory, checkout, crawler, parking and reservations.','Java and Spring depth helps for backend teams.'],
  dsa:[['Number of islands','b:119','','hi:1'],['Search in a rotated sorted array','lc:search-in-rotated-sorted-array','Binary search; decide which half is sorted.','lod'],['Partition equal subset sum','lc:partition-equal-subset-sum','0/1 knapsack on sum/2 with a boolean DP.','lod'],
   ['Merge k sorted lists','lc:merge-k-sorted-lists','Min-heap of list heads.','lod'],['Longest substring without repeating characters','b:31','','lod'],['Group anagrams','lc:group-anagrams','Key by letter counts.','lod'],['House robber','b:148','','lod'],['Rotten oranges','b:120','','core']],
  sd:[['Web crawler','sd:web-crawler hi:problem-breakdowns/web-crawler','hi:2'],['Parking garage reservation and payment','sd:parking-garage-system','lod'],['E-commerce checkout','sd:shopping-cart','core'],['Warehouse inventory','sd:inventory-warehouse','core']],
  lld:[['Parking lot management','dp:parking-lot','hi:1'],['Inventory management','dp:inventory-lld','core'],['Online shopping cart','dp:online-shopping','core']],
  jv:['jv-di','jv-tx','jv-jpa','jv-prod','jv-btree'],
  beh:['Tell me about a conflict you had at work.','A time you improved performance or cost in production.','How do you make decisions when requirements are unclear?']},
 {id:'goldman-sachs',name:'Goldman Sachs',mark:'GS',
  loop:'An online test, then a "superday" of back-to-back coding rounds (often on CoderPad), plus design for experienced hires and behavioural. Maths and probability questions appear.',
  focus:['Arrays, strings, DP and some probability.','Job scheduler and key-value stores for design.','Clean Java, edge cases and complexity.'],
  dsa:[['First unique character in a string','lc:first-unique-character-in-a-string','Count letters, then the first index with count 1.','hi:4'],['Shortest compression using a doubling macro','','DP over prefixes: extend by one char, or double when the second half equals the first.','hi:3'],
   ['Highest average score','','Map name → (sum, count), take the max floor average.','lod'],['Linked list cycle','b:53','','lod'],['Two sum','b:13','','lod'],['Valid parentheses','b:81','','lod'],
   ['Expected tosses to see all faces of a 12-sided die','','Coupon collector: sum of 12/(12−k) for k = 0..11 ≈ 37.2.','lod'],['Trapping rainwater','b:10','','core'],['Best time to buy and sell stock with fee','b:151','','core']],
  sd:[['Job scheduler','sd:job-scheduler hi:problem-breakdowns/job-scheduler','hi:1'],['Web scraping engine','sd:web-crawler hi:problem-breakdowns/web-crawler','lod'],['Design Git','sd:blob-storage','lod'],['Stock exchange matching engine','sd:stock-exchange hi:problem-breakdowns/robinhood','core']],
  lld:[['Key-value store','dp:kv-store-lld','hi:1'],['Stock brokerage order placement','dp:stock-broker','core'],['Banking system','dp:bank-account','core']],
  jv:['jv-hashmap','jv-eq','jv-contend','jv-iso'],
  beh:['Tell me about an issue that would have slowed a project and how you handled it.','A time you had to be very precise under time pressure.','Why finance, and why now?']},
 {id:'flipkart',name:'Flipkart',mark:'F',
  loop:'A problem-solving round, a machine coding round (about 90 minutes, working and extensible code), a system design round for SDE II+, and a hiring manager round.',
  focus:['Machine coding is make-or-break: clean classes, in-memory stores, extensibility, demo-able code.','DSA: trees, sliding window, stacks, graphs.','Design: e-commerce, leaderboards, bookings.'],
  dsa:[['Subarrays with K different integers','lc:subarrays-with-k-different-integers','atMost(K) − atMost(K−1) with a sliding window.','web'],['Maximum frequency stack','lc:maximum-frequency-stack','Map freq → stack; track max freq.','web'],['Concatenated words','lc:concatenated-words','Sort by length, word-break DP against a set of shorter words.','web'],
   ['Construct a binary tree from preorder and inorder','b:104','','web'],['Smallest missing non-negative number','lc:first-missing-positive','Place each value at its index (cyclic sort), then scan.','web'],['Overlapping intervals with a sweep','b:86','','web'],['Sliding window maximum','b:72','','core'],['Course schedule II','b:128','','core']],
  sd:[['BookMyShow','sd:ticket-booking hi:problem-breakdowns/ticketmaster','web'],['Racing game leaderboard with live notifications','sd:leaderboard','web'],['Home services marketplace (UrbanClap)','sd:food-delivery','web'],['Flash sale','sd:flash-sale','core'],['E-commerce checkout','sd:shopping-cart','core']],
  lld:[['Billing with discounts and loyalty points','dp:online-shopping','web'],['Vehicle rental (Zoomcar)','dp:car-rental','web'],['Phonebook / contacts','dp:tiny-search-autocomplete','web'],['Machine coding approach','dp:parking-lot','core']],
  jv:['jv-coll','jv-pools','jv-tx','jv-idem'],
  beh:['Walk me through a design you would change today and why.','A time you shipped under a tight deadline.','How do you handle a disagreement with your manager?']},
 {id:'phonepe',name:'PhonePe',mark:'Pe',
  loop:'Machine coding round (working code, often in-memory), problem solving, system design for SDE II, and a hiring manager round. Payments context is a plus.',
  focus:['Machine coding: clean, extensible, thread-safe where needed.','Graphs, trees, stacks and intervals.','Design: schedulers, search, Q&A, payments.'],
  dsa:[['Optimize water distribution in a village','lc:optimize-water-distribution-in-a-village','Add a virtual node with well costs as edges, then MST (Kruskal with DSU).','hi:1'],['Distribute coins in a binary tree','lc:distribute-coins-in-binary-tree','Post-order: each subtree passes (coins − nodes) up; sum absolute moves.','web'],
   ['Accounts merge','lc:accounts-merge','Union-find on emails.','web'],['Meeting rooms II','lc:meeting-rooms-ii','Min-heap of end times.','web'],['Minimum spanning tree','b:143','','web'],['Next greater element','b:66','','web'],['Min stack','b:75','','web'],['Count subarrays with equal odd and even counts','lc:contiguous-array','Map odd→+1, even→−1; count equal prefix sums.','web']],
  sd:[['Job scheduler','sd:job-scheduler hi:problem-breakdowns/job-scheduler','hi:1'],['Q&A platform (Quora)','sd:message-board','web'],['Web-scale search engine','sd:web-crawler hi:problem-breakdowns/web-crawler','web'],['Music recognition (Shazam)','sd:spotify','web'],['Payment system','sd:payment-system hi:problem-breakdowns/payment-system','core'],['Digital wallet','sd:digital-wallet','core']],
  lld:[['To-do list with analytics','dp:task-manager','web'],['Vehicle rental','dp:car-rental','web'],['BookMyShow','dp:bookmyshow','web'],['Digital wallet (LLD)','dp:digital-wallet-lld','core']],
  jv:['jv-idem','jv-contend','jv-locks','jv-tx','jv-boss-payapi'],
  beh:['Why payments, and what did you learn from your payments work?','A production issue you owned end to end.','A time you pushed back on a requirement.']},
 {id:'stripe',name:'Stripe',mark:'S',
  loop:'Practical rounds rather than puzzles: build a small feature, integrate with an API, and a bug squash in a real codebase; plus system design and behavioural. Code quality and tests matter.',
  focus:['Practical parsing and state machines (cards, fees, invoices).','Design: ledgers, payments, rate limiting, metrics.','Debugging an unfamiliar codebase quickly.'],
  dsa:[['Match payments to invoices via memo line','','Parse each memo, index invoices by id and amount, then match exact first and report leftovers.','hi:4'],['Card number parsing and validation','','Strip spaces, check length by network prefix, run the Luhn checksum.','lod'],
   ['Transaction fee calculation','','Fee = fixed + percentage per method and country; use integer minor units and round once at the end.','lod'],['Optimising money transfer (minimise transfers)','lc:optimal-account-balancing','Net balances, then settle greedily or with backtracking for the minimum.','lod'],
   ['User roles and permissions','','Role → permission sets; a user\'s rights are the union over their roles; check on every action.','lod'],['Debug a deeply embedded bug in a library (bug squash)','','Reproduce with a failing test first, bisect the call path, fix the smallest thing, keep the test.','hi:3']],
  sd:[['Ledger','sd:ledger','hi:30'],['Payment system','sd:payment-system hi:problem-breakdowns/payment-system','lod'],['Rate limiter','sd:rate-limiter hi:problem-breakdowns/distributed-rate-limiter','lod'],['Metrics service','sd:metrics-monitoring hi:problem-breakdowns/metrics-monitoring','lod'],['Webhook delivery','sd:webhook-delivery','core']],
  lld:[['Digital wallet (LLD)','dp:digital-wallet-lld','core'],['Bank accounts and transfers','dp:bank-account','core']],
  jv:['jv-idem','jv-retry','jv-async','jv-schema','jv-boss-payapi'],
  beh:['Describe a complex project and the hardest call you made.','How have you helped another engineer grow or get promoted?','A time your work had a bug in production: what did you change afterwards?']},
 {id:'rippling',name:'Rippling',mark:'Rp',
  loop:'Practical coding that grows in parts (start simple, add features), LLD/machine coding, system design, and hiring manager. Expect extensible class design.',
  focus:['Build-it-in-steps coding with clean classes.','News aggregator is the most reported design.','Rule engines and dashboards for LLD.'],
  dsa:[['Poker hand evaluator with hidden cards','','Rank each hand type with a tuple (category, tie-breakers); enumerate the hidden cards to find the best possible hand.','hi:5'],['Delivery dashboard system (AI-assisted, in parts)','','Model drivers, deliveries and costs; add queries step by step (total cost, cost paid so far, max active drivers in a window).','hi:14'],
   ['Spiral matrix','lc:spiral-matrix','Shrink four boundaries as you go.','lod'],['Text justification','lc:text-justification','Greedy pack words per line, spread spaces from the left, last line left-aligned.','lod'],['Wildcard matching','b:163','','lod'],
   ['Longest duplicate substring','lc:longest-duplicate-substring','Binary search the length with rolling hash.','web'],['Matrix block sum','lc:matrix-block-sum','2D prefix sums.','web']],
  sd:[['News aggregator','sd:news-aggregator hi:problem-breakdowns/google-news','hi:120'],['News feed ranking','sd:news-feed hi:problem-breakdowns/fb-news-feed','hi:1'],['Event rollup and aggregation','sd:ad-click-aggregation hi:problem-breakdowns/ad-click-aggregator','web'],['Payroll / job scheduler','sd:job-scheduler hi:problem-breakdowns/job-scheduler','core']],
  lld:[['Rule evaluation engine','dp:notification-lld','web'],['Food delivery','dp:food-delivery-lld','web'],['Article management','dp:learning-platform','web'],['Employee grouping with filters','dp:spreadsheet','web']],
  jv:['jv-modern','jv-streams','jv-generics','jv-rest'],
  beh:['Tell me about constructive feedback you received and what you changed.','A time you moved fast and it went wrong.','What would you own in your first 90 days here?']},
 {id:'oracle',name:'Oracle',mark:'O',
  loop:'Several coding rounds on core data structures, a design round (OCI teams ask cloud systems), and a hiring manager round.',
  focus:['Classic DS: LRU, tries, linked lists.','Cloud-flavoured design: streaming, monitoring, pipelines.','OOP design such as elevators.'],
  dsa:[['LRU cache','b:78','','hi:20'],['Implement a trie','b:166','','lod'],['Merge two sorted lists','b:58','','lod'],['Linked list cycle','b:53','','lod'],['Product of array except self','lc:product-of-array-except-self','Prefix and suffix products without division.','lod'],['Insert, delete, getRandom in O(1)','lc:insert-delete-getrandom-o1','Array plus index map.','lod'],['Valid parentheses','b:81','','lod'],['Two sum','b:13','','lod']],
  sd:[['Metrics monitoring and alerting','sd:metrics-monitoring hi:problem-breakdowns/metrics-monitoring','hi:2'],['Kinesis-like streaming service','sd:distributed-queue hi:deep-dives/kafka','lod'],['Fault-tolerant document pipeline','sd:job-scheduler','lod'],['Distributed file system','sd:file-storage hi:problem-breakdowns/dropbox','lod'],['Ticketing with concurrent purchases','sd:ticket-booking hi:problem-breakdowns/ticketmaster','lod']],
  lld:[['Elevator system','dp:elevator','hi:2'],['Vending machine','dp:vending-machine','core']],
  jv:['jv-gc','jv-gcpick','jv-leak','jv-btree','jv-iso'],
  beh:['How would you evaluate a read-heavy multi-zone service architecture?','A cross-team proposal you had to push through.','A time you disagreed with your manager.']},
 {id:'adobe',name:'Adobe',mark:'Ad',
  loop:'Coding rounds (arrays, DP, trees), one design round, and a director or hiring manager round. Some teams add a machine coding style question.',
  focus:['Sliding window, DP and trees.','Design: auctions, uploads and delivery, config services.','Rate limiters show up both as code and as design.'],
  dsa:[['Sliding window rate limiter','dp:rate-limiter-lld','','hi:1'],['Longest substring with at most K distinct characters','b:35','','hi:1'],['Flatten a nested list iterator','lc:flatten-nested-list-iterator','Stack of iterators; advance lazily in hasNext.','hi:1'],
   ['Game of life','lc:game-of-life','In place with two extra states for "was alive, now dead" and the reverse.','lod'],['Top K frequent elements','lc:top-k-frequent-elements','Bucket sort.','lod'],['0/1 knapsack','b:153','','lod'],['House robber','b:148','','lod'],['Move zeroes','lc:move-zeroes','Write pointer.','lod']],
  sd:[['Online auction','sd:online-auction hi:problem-breakdowns/online-auction','hi:1'],['Password reset system','sd:password-reset','hi:1'],['Video upload and delivery','sd:youtube hi:problem-breakdowns/youtube','lod'],['Configuration management service','sd:config-service','lod'],['E-commerce typeahead','sd:search-autocomplete','lod'],['Unique random numbers at huge scale','sd:unique-id','lod']],
  lld:[['Rate limiter (LLD)','dp:rate-limiter-lld','hi:1'],['Linux-like file system commands','dp:file-system','lod']],
  jv:['jv-coll','jv-pools','jv-http','jv-auth'],
  beh:['A design decision you made that others doubted.','How you handled a slipping deadline.','What makes good code review?']},
 {id:'linkedin',name:'LinkedIn',mark:'Li',
  loop:'Coding rounds, a system design (often "host" style with deep dives), a technical communication round about your past project, and hiring manager.',
  focus:['Trees, graphs, intervals.','Design: metrics monitoring, typeahead, messaging.','Explain one past system deeply and clearly.'],
  dsa:[['Number of islands','b:119','','hi:11'],['Interval addition and next-interval lookup (AI-assisted)','lc:range-module','Sorted map of disjoint intervals; merge on add, floor/ceiling lookups.','hi:3'],['Find leaves of a binary tree','lc:find-leaves-of-binary-tree','Group nodes by height (distance from the deepest leaf below).','lod'],
   ['Best meeting point','lc:best-meeting-point','Median of rows and of columns separately.','lod'],['Symmetric tree','lc:symmetric-tree','Mirror recursion.','lod'],['Valid parentheses','b:81','','lod'],['Maximum depth of a binary tree','lc:maximum-depth-of-binary-tree','DFS.','lod']],
  sd:[['Metrics monitoring and alerting','sd:metrics-monitoring hi:problem-breakdowns/metrics-monitoring','hi:29'],['Typeahead for person search','sd:search-autocomplete','lod'],['Distributed messaging','sd:chat-app hi:problem-breakdowns/whatsapp','lod'],['Recommendations','sd:recommendation','lod'],['Social graph','sd:social-graph','core']],
  lld:[['Notification system (LLD)','dp:notification-lld','core']],
  jv:['jv-cf','jv-retry','jv-prod','jv-boss-incident'],
  beh:['Walk me through a project you worked on and your role in detail.','How did you motivate a team with low morale?','A time you simplified something complex for others.']},
 {id:'databricks',name:'Databricks',mark:'Db',
  loop:'Hard coding rounds (often with concurrency or systems flavour), a system design round, and a hiring manager round; reference checks are known to matter.',
  focus:['Intervals, CIDR/IP, tries, concurrency in code.','Design: marketplaces, ingestion pipelines, chat.','Write thread-safe code and explain it.'],
  dsa:[['IP to CIDR','lc:ip-to-cidr','Convert to an int, repeatedly take the largest block aligned at the current address that fits the remaining count.','hi:8'],['Interval range tracking','lc:range-module','Sorted map of disjoint intervals.','lod'],
   ['Multi-threaded log writer','dp:logger','Producer threads put lines on a BlockingQueue, one writer thread batches to disk.','web'],['KV store with rolling QPS','dp:kv-store-lld','Store plus a per-second ring buffer of counts for the last N seconds.','web'],['Modified tic-tac-toe','dp:tic-tac-toe','','lod'],['Revenue tracking with referrals','','Map customer → revenue and referrer; walk referral chains with memoised totals.','web']],
  sd:[['Book seller platform','sd:book-marketplace','hi:110'],['Retail POS ingestion and stockout forecasting','sd:analytics-dashboard','hi:2'],['Slack-like chat','sd:chat-app hi:problem-breakdowns/whatsapp','web'],['Job / task scheduler','sd:job-scheduler hi:problem-breakdowns/job-scheduler','core']],
  lld:[['Task scheduler','dp:task-manager','hi:1'],['Key-value store with TTL and transactions','dp:kv-store-lld','core']],
  jv:['jv-jmm','jv-cbug','jv-pools','jv-contend'],
  beh:['Tell me about a time you made an error in judgment.','The hardest bug you fixed.','A time you raised the bar for your team.']},
 {id:'apple',name:'Apple',mark:'A',
  loop:'Team-specific loops: coding, domain depth and a manager round; design depends on the team.',
  focus:['Arrays, linked lists, trees, stacks.','Be ready for deep questions on your own projects.'],
  dsa:[['Reverse nodes in k-group','b:64','','core'],['LRU cache','b:78','','core'],['Implement a min stack','b:75','','core']],sd:[['Distributed cache','sd:distributed-cache hi:problem-breakdowns/distributed-cache','core']],lld:[],jv:['jv-hashmap','jv-pools'],
  beh:['Why this team?','A time you went deep to find a root cause.']},
 {id:'rubrik',name:'Rubrik',mark:'R',
  loop:'Coding rounds, an LLD or systems round, and a hiring manager round. Your target role uses Docker, Kubernetes and design patterns.',
  focus:['Graphs, stacks and binary search.','Docker and Kubernetes basics from the System Design track.','Design patterns and your resume.'],
  dsa:[['Snapshot-aware key-value store','dp:kv-store-lld','','core']],sd:[['Object storage','sd:blob-storage','core'],['Distributed lock service','sd:distributed-lock','core']],lld:[['Key-value store with TTL and transactions','dp:kv-store-lld','core']],jv:['jv-pools','jv-prod'],
  beh:['Why enterprise apps and backup/data security?']}
];

/* ---------- Company packs: state, items and page ---------- */
const PK_PER_DAY_MIN=3;
function pkState(){if(!game.packs||typeof game.packs!=='object')game.packs={};const s=game.packs;if(!s.done||typeof s.done!=='object')s.done={};if(!s.date||typeof s.date!=='object')s.date={};if(typeof s.cur!=='string'||!PACKS.some(p=>p.id===s.cur))s.cur=(typeof game.co==='string'&&PACKS.some(p=>p.id===game.co))?game.co:'google';return s;}
function pkLinks(str){const o={};String(str||'').split(/\s+/).filter(Boolean).forEach(t=>{const i=t.indexOf(':');if(i>0)o[t.slice(0,i)]=t.slice(i+1);});return o;}
function pkSrc(s){if(!s)return'';const [k,n]=String(s).split(':');return n?`${n} report${n==='1'?'':'s'} · ${PACK_SRC[k]||k}`:(PACK_SRC[k]||k);}
const pkBankQ=id=>(typeof data!=='undefined'&&Array.isArray(data)?data:[]).find(q=>String(q.id)===String(id));
const pkProb=(tk,id)=>(typeof PROB==='object'&&PROB[tk]||[]).find(p=>p.id===id);
const pkLesson=id=>(TRACKS.jv?TRACKS.jv.lessons:[]).find(l=>l.id===id);
function pkItems(p){
 const out=[];
 (p.dsa||[]).forEach(([t,link,hint,src])=>out.push({key:'d:'+t,kind:'dsa',t,L:pkLinks(link),hint,src}));
 const co=typeof COMPANIES!=='undefined'&&COMPANIES.find(c=>c.id===p.id);
 if(co&&typeof CQ==='object')co.qs.forEach(id=>{const c=CQ[id];if(c&&!out.some(x=>x.t.toLowerCase()===String(c[0]).toLowerCase()))out.push({key:'q:'+id,kind:'dsa',t:c[0],L:{cq:id},hint:'',src:'lod',diff:c[2]});});
 (p.sd||[]).forEach(([t,link,src])=>out.push({key:'s:'+t,kind:'sd',t,L:pkLinks(link),src}));
 (p.lld||[]).forEach(([t,link,src])=>out.push({key:'l:'+t,kind:'lld',t,L:pkLinks(link),src}));
 (p.jv||[]).forEach(id=>{const l=pkLesson(id);if(l)out.push({key:'j:'+id,kind:'jv',t:l.t,L:{jv:id},src:'core',i:l.i});});
 (p.beh||[]).forEach((t,i)=>out.push({key:'b:'+i,kind:'beh',t,L:{},src:''}));
 return out;
}
function pkAuto(it){
 const L=it.L;
 if(L.b){const q=pkBankQ(L.b);if(q&&q.status==='Done')return true;}
 if(it.kind==='sd'&&L.sd&&typeof probGet==='function'&&pkProb('sd',L.sd)&&probGet(L.sd).status==='solved')return true;
 if(it.kind==='lld'&&L.dp&&typeof probGet==='function'&&pkProb('dp',L.dp)&&probGet(L.dp).status==='solved')return true;
 if(L.jv&&learnDone('jv',L.jv))return true;
 return false;
}
function pkIsDone(pid,it){const d=pkState().done[pid];return !!(d&&d[it.key])||pkAuto(it);}
function pkToggle(pid,key){const s=pkState();const d=s.done[pid]||(s.done[pid]={});if(d[key])delete d[key];else{d[key]=dateStamp(new Date());gameLog({t:'pack',xp:5,co:pid});}gameSave();renderPacks();}
function pkPick(id){pkState().cur=id;gameSave();renderPacks();}
function pkSetDate(v){const s=pkState();if(isStamp(v))s.date[s.cur]=v;else delete s.date[s.cur];gameSave();renderPacks();}
function pkStats(p){const items=pkItems(p),done=items.filter(it=>pkIsDone(p.id,it)).length;return{items,done,total:items.length,pct:items.length?Math.round(done/items.length*100):0};}
// Today's set: the next coding questions plus one design and one Java level, spread so the rest fits before the interview date.
function pkToday(p,items){
 const s=pkState(),left=items.filter(it=>!pkIsDone(p.id,it)&&it.kind!=='beh');
 let n=4;const dt=s.date[p.id];if(dt){const days=Math.max(1,Math.round((new Date(dt+'T00:00:00')-new Date(dateStamp(new Date())+'T00:00:00'))/864e5));n=Math.max(PK_PER_DAY_MIN,Math.ceil(left.length/days));}
 const by=k=>left.filter(it=>it.kind===k),pick=[],take=(arr,c)=>{for(const it of arr){if(pick.length>=n||c<=0)break;if(!pick.includes(it)){pick.push(it);c--;}}};
 take(by('dsa'),Math.max(1,Math.ceil(n/2)));take(by('sd').concat(by('lld')),1);take(by('jv'),1);take(left,n);
 return{pick,n,left:left.length,days:dt?Math.max(0,Math.round((new Date(dt+'T00:00:00')-new Date(dateStamp(new Date())+'T00:00:00'))/864e5)):null};
}
const PK_KIND={dsa:'Coding',sd:'System design',lld:'LLD and machine coding',jv:'Java and backend',beh:'Behavioural'};
function pkActions(it){
 const L=it.L,a=[];
 if(L.b){const q=pkBankQ(L.b);if(q){if(q.url)a.push(`<a class="btn ghost" href="${esc(String(q.url).split('?')[0])}" target="_blank" rel="noopener">Open question ↗</a>`);a.push(`<button class="btn ghost" type="button" onclick="pkBank('${esc(L.b)}')">In your question bank</button>`);}}
 if(L.lc)a.push(`<a class="btn ghost" href="https://leetcode.com/problems/${esc(L.lc)}/" target="_blank" rel="noopener">LeetCode ↗</a>`);
 if(L.cq&&CQ[L.cq])a.push(`<a class="btn ghost" href="${esc(CQ[L.cq][3])}" target="_blank" rel="noopener">The reported question ↗</a>`);
 if(L.sd){const P=pkProb('sd',L.sd);if(P)a.push(`<button class="btn ${it.kind==='sd'?'primary':'ghost'}" type="button" onclick="pkProbGo('sd','${esc(L.sd)}')">Practise: ${esc(P.t)}</button>`);}
 if(L.dp){const P=pkProb('dp',L.dp);if(P)a.push(`<button class="btn ${it.kind==='lld'?'primary':'ghost'}" type="button" onclick="pkProbGo('dp','${esc(L.dp)}')">Practise: ${esc(P.t)}</button>`);}
 if(L.jv)a.push(`<button class="btn primary" type="button" onclick="pkLevel('${esc(L.jv)}')">▶ Play level</button>`);
 if(L.hi)a.push(`<a class="btn ghost" href="https://www.hellointerview.com/learn/system-design/${esc(L.hi)}" target="_blank" rel="noopener">Hello Interview ↗</a>`);
 if(it.kind==='beh')a.push(`<button class="btn ghost" type="button" onclick="nav('behavioral')">Practise out loud</button>`);
 return a.join('');
}
function pkRow(p,it){
 const done=pkIsDone(p.id,it),auto=pkAuto(it),L=it.L;
 const path=L.hi&&typeof hiLocalUrl==='function'?`<div class="pk-path" title="Your saved copy on the Mac. Copy it into a new tab.">${esc(hiLocalUrl(L.hi))}</div>`:'';
 return `<div class="pk-row${done?' done':''}"><label class="pk-tick"><input type="checkbox" ${done?'checked':''} ${auto?'disabled title="Done in the dojo"':''} onchange="pkToggle('${p.id}','${esc(it.key)}')" aria-label="Mark ${esc(it.t)} done"></label><div class="pk-main"><div class="pk-t">${it.i?it.i+' ':''}${esc(it.t)}${it.diff?` <span class="pill todo">${esc(it.diff)}</span>`:''}${auto?' <span class="pill done">Done in the dojo</span>':''}</div>${it.src?`<div class="mini pk-src">${esc(pkSrc(it.src))}</div>`:''}${it.hint?`<div class="pk-hint">💡 ${esc(it.hint)}</div>`:''}${path}<div class="pk-acts">${pkActions(it)}</div></div></div>`;
}
function renderPacks(){
 const box=document.getElementById('pkBody');if(!box)return;
 const s=pkState(),p=PACKS.find(x=>x.id===s.cur)||PACKS[0],st=pkStats(p),td=pkToday(p,st.items);
 const chips=PACKS.map(x=>{const y=pkStats(x);return `<button type="button" class="co-chip pk-chip${x.id===p.id?' active':''}" onclick="pkPick('${x.id}')"><span>${esc(x.mark)}</span>${esc(x.name)}<small>${y.pct}%</small></button>`;}).join('');
 const date=s.date[p.id]||'';
 let html=`<div class="card pk-chips">${chips}</div>`;
 html+=`<div class="card pk-head"><div class="pk-hrow"><div><div class="eyebrow">${esc(p.name.toUpperCase())} PACK</div><h3>${esc(p.name)}: ${st.done} of ${st.total} done</h3></div><label class="pk-date">Interview date <input type="date" value="${esc(date)}" onchange="pkSetDate(this.value)"></label></div><div class="bar"><span style="width:${st.pct}%"></span></div><p class="pk-loop">${esc(p.loop)}</p><ul class="pk-focus">${p.focus.map(f=>`<li>${esc(f)}</li>`).join('')}</ul></div>`;
 html+=`<div class="card pk-today"><div class="card-head"><div><h3>Today's set</h3><div class="sub">${td.days!==null?(td.days<=0?'INTERVIEW DAY · LIGHT REVIEW ONLY':`${td.days} DAY${td.days===1?'':'S'} LEFT · ${td.left} TO GO · ABOUT ${td.n} A DAY`):`${td.left} TO GO · ADD YOUR INTERVIEW DATE TO SPREAD THEM OUT`}</div></div></div>${td.pick.length?td.pick.map(it=>pkRow(p,it)).join(''):'<p class="mini">Everything in this pack is done. Replay the Java levels or pick another company.</p>'}</div>`;
 ['dsa','sd','lld','jv','beh'].forEach(k=>{const arr=st.items.filter(it=>it.kind===k);if(!arr.length)return;const d=arr.filter(it=>pkIsDone(p.id,it)).length;
  html+=`<details class="card pk-sec" ${k==='dsa'||k==='sd'?'open':''}><summary><h3>${PK_KIND[k]}</h3><span class="mini">${d} / ${arr.length}</span></summary>${arr.map(it=>pkRow(p,it)).join('')}</details>`;});
 html+=`<p class="mini">Report counts come from the questions Hello Interview shows without Premium, so they are a sample, not the full list. Hints are short pointers in our own words; the dojo buttons open the closest matching dojo problem or level. Questions you finish in the dojo tick themselves here.</p>`;
 box.innerHTML=html;
}
function pkBank(id){nav('bank');const s=document.getElementById('bankSearch'),q=pkBankQ(id);if(s&&q){s.value=q.question;renderBank();}}
function pkProbGo(tk,id){nav(tk==='dp'?'dpprob':'sdprob');probOpen(tk,id);}
function pkLevel(id){jvSee('jv',id);}
(function(){
 const css=document.createElement('style');
 css.textContent=`.pk-chips{display:flex;flex-wrap:wrap;gap:8px}.pk-chip small{color:var(--muted);font-weight:600;margin-left:2px}
.pk-head h3{margin:4px 0 10px}.pk-hrow{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;flex-wrap:wrap}
.pk-date{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted)}.pk-date input{background:#ffffff0d;border:1px solid var(--line);color:inherit;border-radius:8px;padding:6px 8px;font:inherit;color-scheme:dark}
.pk-loop{margin:12px 0 6px;line-height:1.55}.pk-focus{margin:0;padding-left:18px;color:var(--muted);line-height:1.6}
.pk-sec summary{display:flex;justify-content:space-between;align-items:center;cursor:pointer;list-style:none}.pk-sec summary::-webkit-details-marker{display:none}.pk-sec summary h3{margin:0}
.pk-row{display:flex;gap:12px;padding:12px 0;border-top:1px solid var(--line)}.pk-row:first-of-type{border-top:0}.pk-row.done .pk-t{opacity:.6;text-decoration:line-through}
.pk-tick input{width:18px;height:18px;margin-top:2px;accent-color:var(--accent)}.pk-main{flex:1;min-width:0}.pk-t{font-weight:650}
.pk-src{margin-top:2px}.pk-hint{margin-top:6px;color:var(--muted);line-height:1.5}.pk-path{margin-top:6px;font:11px/1.4 ui-monospace,monospace;color:var(--muted);word-break:break-all;user-select:all}
.pk-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.pk-acts .btn{padding:5px 10px;font-size:12px}`;
 document.head.appendChild(css);
 const _navPk=nav;nav=function(v){_navPk(v);if(v==='packs')renderPacks();};
})();
