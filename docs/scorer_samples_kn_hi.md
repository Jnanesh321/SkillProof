# Live LLM Scorer Samples — Kannada (kn) & Hindi (hi)

- **Model:** Google AI Studio (`gemini-3.5-flash-lite`, `temperature = 0`, Leave-One-Out anchor exclusion)
- **Purpose:** Native-speaker review of score, verbatim evidence quotes, and reasoning.

## Kannada Samples (3)

### A008 (Prompt P1) — Human: 3 | LLM (llm): 3
- **Answer:** ಇಂಡೆಕ್ಸ್ ಎಂದರೆ ಪುಸ್ತಕದ ಹಿಂದಿನ ಪಟ್ಟಿ ಇದ್ದಂತೆ. ಅದರಿಂದ ನಮಗೆ ಬೇಕಾದ ಪುಟ ನೇರವಾಗಿ ಸಿಗುತ್ತದೆ. ಡೇಟಾಬೇಸ್‌ನಲ್ಲಿ ಹುಡುಕಾಟ ವೇಗವಾಗುತ್ತದೆ, ಆದರೆ ಸ್ವಲ್ಪ ಹೆಚ್ಚು ಜಾಗ ಬೇಕಾಗುತ್ತದೆ.
- **Quoted Evidence:** `ಇಂಡೆಕ್ಸ್ ಎಂದರೆ ಪುಸ್ತಕದ ಹಿಂದಿನ ಪಟ್ಟಿ ಇದ್ದಂತೆ. ಅದರಿಂದ ನಮಗೆ ಬೇಕಾದ ಪುಟ ನೇರವಾಗಿ ಸಿಗುತ್ತದೆ. ಡೇಟಾಬೇಸ್‌ನಲ್ಲಿ ಹುಡುಕಾಟ ವೇಗವಾಗುತ್ತದೆ, ಆದರೆ ಸ್ವಲ್ಪ ಹೆಚ್ಚು ಜಾಗ ಬೇಕಾಗುತ್ತದೆ.`
- **Reason:** The answer correctly explains a database index using the textbook index analogy, mentions the benefit of faster searches, and notes the trade-off of using more storage space. It is clear, correct, and includes a relevant analogy.

### A015 (Prompt P2) — Human: 2 | LLM (llm): 3
- **Answer:** ಮೊದಲು ಯಾವ ವಾರ ಮತ್ತು ಯಾವ ವಸ್ತುವಿನ ಮಾರಾಟ ಕಡಿಮೆಯಾಯಿತು ಎಂದು ನೋಡುತ್ತೇನೆ. ನಂತರ ಜಾಹೀರಾತು ಮತ್ತು ಬೆಲೆ ಪರಿಶೀಲಿಸುತ್ತೇನೆ.
- **Quoted Evidence:** `ಮೊದಲು ಯಾವ ವಾರ ಮತ್ತು ಯಾವ ವಸ್ತುವಿನ ಮಾರಾಟ ಕಡಿಮೆಯಾಯಿತು ಎಂದು ನೋಡುತ್ತೇನೆ. ನಂತರ ಜಾಹೀರಾತು ಮತ್ತು ಬೆಲೆ ಪರಿಶೀಲಿಸುತ್ತೇನೆ.`
- **Reason:** The answer provides a correct and clear approach to investigating the drop in sales by checking specific variables like week and product first, followed by ads and price. It gives a practical method from experience, scoring a 3 similarly to the calibration examples in regional languages.

### A022 (Prompt P3) — Human: 3 | LLM (llm): 3
- **Answer:** ನಾನು ನಮ್ಮ ಕ್ಲಬ್‌ಗಾಗಿ ಒಂದು ಹಾಜರಾತಿ ಪಟ್ಟಿ ಮಾಡಿದೆ. ಡೇಟಾ ಉಳಿಸುವ ಭಾಗ ನನ್ನದು. ಮೊದಲು ಹೆಸರು ಎರಡು ಬಾರಿ ಬರುತ್ತಿತ್ತು, ಅದನ್ನು ಪರಿಶೀಲನೆ ಸೇರಿಸಿ ಸರಿಪಡಿಸಿದೆ.
- **Quoted Evidence:** `ನಾನು ನಮ್ಮ ಕ್ಲಬ್‌ಗಾಗಿ ಒಂದು ಹಾಜರಾತಿ ಪಟ್ಟಿ ಮಾಡಿದೆ. ಡೇಟಾ ಉಳಿಸುವ ಭಾಗ ನನ್ನದು. ಮೊದಲು ಹೆಸರು ಎರಡು ಬಾರಿ ಬರುತ್ತಿತ್ತು, ಅದನ್ನು ಪರಿಶೀಲನೆ ಸೇರಿಸಿ ಸರಿಪಡಿಸಿದೆ.`
- **Reason:** The answer describes a specific project built (attendance list for a club), clearly states the user's part (saving data), mentions what went wrong (duplicate names), and explains how it was fixed (added validation). It includes a clear reason and example, matching the score 3 criteria.

## Hindi Samples (3)

### A007 (Prompt P1) — Human: 3 | LLM (llm): 3
- **Answer:** इंडेक्स किताब के पीछे की सूची जैसा होता है। उससे हमें सीधे सही पन्ना मिल जाता है, पूरी किताब नहीं पढ़नी पड़ती। डेटाबेस में भी यही होता है, ढूँढना तेज़ हो जाता है, पर थोड़ी जगह ज़्यादा लगती है।
- **Quoted Evidence:** `इंडेक्स किताब के पीछे की सूची जैसा होता है। उससे हमें सीधे सही पन्ना मिल जाता है`; `डेटाबेस में भी यही होता है, ढूँढना तेज़ हो जाता है, पर थोड़ी जगह ज़्यादा लगती है।`
- **Reason:** The answer provides a clear and correct explanation of a database index using an intuitive analogy (book index). It mentions the benefit (faster searching) and the trade-off (takes a bit more space), which fits the rubric score of 3.

### A014 (Prompt P2) — Human: 3 | LLM (llm): 3
- **Answer:** सबसे पहले देखूँगा कि गिरावट किस हफ़्ते, किस सामान और किस शहर में हुई। फिर देखूँगा कि वेबसाइट में दिक्कत थी या ज़रूरी सामान स्टॉक में नहीं था।
- **Quoted Evidence:** `सबसे पहले देखूँगा कि गिरावट किस हफ़्ते, किस सामान और किस शहर में हुई। फिर देखूँगा कि वेबसाइट में दिक्कत थी या ज़रूरी सामान स्टॉक में नहीं था।`
- **Reason:** The candidate provides a correct and clear approach to diagnosing the sales drop by segmenting the data (week, item, city) and checking operational issues like website problems and stock-outs, backed by logical reasoning similar to the calibration anchor for score 3.

### A021 (Prompt P3) — Human: 3 | LLM (llm): 3
- **Answer:** मैंने कॉलेज क्लब के लिए रजिस्ट्रेशन फ़ॉर्म बनाया। डेटा सेव करने का हिस्सा मेरा था। शुरू में एक ही व्यक्ति दो बार जुड़ जाता था, मैंने फ़ोन नंबर से जाँच जोड़कर ठीक किया।
- **Quoted Evidence:** `मैंने कॉलेज क्लब के लिए रजिस्ट्रेशन फ़ॉर्म बनाया। डेटा सेव करने का हिस्सा मेरा था। शुरू में एक ही व्यक्ति दो बार जुड़ जाता था, मैंने फ़ोन नंबर से जाँच जोड़कर ठीक किया।`
- **Reason:** उत्तर स्पष्ट और सही है, इसमें प्रोजेक्ट का विवरण, अपनी भूमिका और आई हुई समस्या (डुप्लीकेट एंट्री) को फोन नंबर से ठीक करने का एक व्यावहारिक कारण व उदाहरण दिया गया है।
