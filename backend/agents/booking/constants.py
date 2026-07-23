LOCAL_LOCATION_CODES = {
    "delhi": "DEL",
    "new delhi": "DEL",
    "gurgaon": "DEL",
    "gurugram": "DEL",
    "noida": "DEL",
    "mumbai": "BOM",
    "bombay": "BOM",
    "bangalore": "BLR",
    "bengaluru": "BLR",
    "goa": "GOI",
    "hyderabad": "HYD",
    "dubai": "DXB",
    "bangkok": "BKK",
    "chennai": "MAA",
    "lucknow": "LKO",
    "kolkata": "CCU",
    "calcutta": "CCU",
    "pune": "PNQ",
    "ahmedabad": "AMD",
    "patna": "PAT",
    "ranchi": "IXR",
}

LOCAL_IATA_CODES = {
    "DEL", "BOM", "BLR", "GOI", "HYD", "DXB", "BKK", "MAA", "LKO",
    "CCU", "PNQ", "AMD", "PAT", "IXR",
}

WEEKDAY_TO_INDEX = {
    "monday": 0,
    "tuesday": 1,
    "wednesday": 2,
    "thursday": 3,
    "friday": 4,
    "saturday": 5,
    "sunday": 6,
}

MONTH_NAME_TO_INDEX = {
    "jan": 1,
    "january": 1,
    "feb": 2,
    "february": 2,
    "mar": 3,
    "march": 3,
    "apr": 4,
    "april": 4,
    "may": 5,
    "jun": 6,
    "june": 6,
    "jul": 7,
    "july": 7,
    "aug": 8,
    "august": 8,
    "sep": 9,
    "sept": 9,
    "september": 9,
    "oct": 10,
    "october": 10,
    "nov": 11,
    "november": 11,
    "dec": 12,
    "december": 12,
}

STOPWORDS_LOCATION_TOKENS = {
    "get", "go", "travel", "fly", "book", "check", "find", "enjoy", "explore", "visit", "plan"
}

GREETING_KEYWORDS = {
    "hi", "hello", "hey", "good morning", "good afternoon", "good evening"
}

SMALL_TALK_RESPONSES = {
    "how are you": "I am doing great, thanks for asking. I can help you find flights, compare fares, or suggest destinations.",
    "thanks": "Happy to help. If you want, I can also suggest the best-value travel dates.",
    "thank you": "You are welcome. I can keep searching until we find a great fare.",
}

CONFIRMATION_PHRASES = {
    "yes", "ok", "okay", "sure", "continue", "book it", "go ahead", "proceed", "confirm", "yes book it"
}

TRAVEL_DISCOVERY_HINTS = {
    "vacation", "holiday", "trip ideas", "recommend", "suggest", "weekend", "budget", "cheapest places",
    "where should i go", "where to travel", "travel inspiration", "best cities", "best destination",
    "best place", "top places", "where can i fly", "spiritual", "pilgrimage", "temple", "holy",
    "river place", "religious place", "sacred", "holy place", "dham", "darshan", "shrine",
    "nightlife", "party", "clubbing", "shopping", "heritage", "hills", "snow", "trek", "trekking",
    "foodie", "food trip", "cuisine", "romantic", "honeymoon", "anniversary", "adventure",
}

CABIN_ALIASES = {
    "economy": "economy",
    "premium economy": "premium_economy",
    "premium": "premium_economy",
    "business": "business",
    "first": "first",
}

DESTINATION_TRAITS = {
    "BLR": {"dosa", "tech", "lakes", "nearby_river", "weekend", "nature", "hills", "vacation", "holiday", "food"},
    "MAA": {"dosa", "coastal", "beach", "culture", "food", "spiritual", "temple", "weekend", "holiday"},
    "BOM": {"street_food", "nightlife", "urban", "food", "weekend", "vacation", "shopping", "heritage"},
    "GOI": {"beach", "river", "relax", "food", "weekend", "vacation", "holiday", "romantic", "nature", "nightlife", "party"},
    "LKO": {"river", "heritage", "food", "spiritual", "temple", "family", "holiday", "biryani"},
    "HYD": {"biryani", "food", "heritage", "spiritual", "weekend"},
    "CCU": {"culture", "food", "river", "spiritual", "heritage", "temple"},
    "DXB": {"luxury", "shopping", "urban", "vacation", "holiday", "family", "beach", "romantic"},
    "BKK": {"shopping", "nightlife", "food", "vacation", "holiday", "weekend", "party", "romantic"},
    "IXR": {"nature", "hills", "waterfall", "weekend", "holiday", "adventure", "trek"},
    "PAT": {"heritage", "spiritual", "temple", "family"},
    "AMD": {"spiritual", "temple", "heritage", "culture", "family", "holiday"},
    "PNQ": {"nature", "hills", "food", "weekend", "heritage", "culture", "vacation"},
}