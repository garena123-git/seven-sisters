# RELATIONSHIP RULES

関係性は方向性を持つ。A→BとB→Aを別々に保存する。

## 指標（0〜100）
- closeness：親密度
- trust：信頼
- admiration：憧れ
- romantic_interest：恋愛感情
- jealousy：嫉妬
- awkwardness：緊張・気まずさ

数値は補助情報であり、出来事の記録と本人の主観を優先する。数値変化には必ず `cause_event_ids` を付ける。根拠のない急上昇・急降下は禁止。片思い、友情、無関心、三角関係、未確定状態を許容する。
