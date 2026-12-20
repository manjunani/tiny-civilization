use serde_json::{Value, json};

use crate::text::{SAY_LIMIT, SKILL_BUDGET, SKILL_MAX, SKILL_NAMES, WRITE_LIMIT};

fn tagged(kind: &str, properties: Value, required: &[&str], description: &str) -> Value {
    let mut all_properties = json!({ "type": { "const": kind } });
    if let (Some(all), Some(extra)) = (all_properties.as_object_mut(), properties.as_object()) {
        for (key, value) in extra {
            all.insert(key.clone(), value.clone());
        }
    }
    let mut needed = vec!["type"];
    needed.extend_from_slice(required);
    json!({
        "title": kind,
        "description": description,
        "type": "object",
        "properties": all_properties,
        "required": needed,
        "additionalProperties": false,
    })
}

fn said(description: &str) -> Value {
    json!({ "type": "string", "minLength": 1, "maxLength": SAY_LIMIT, "description": description })
}

fn citizen() -> Value {
    json!({ "type": "integer", "minimum": 0, "description": "a living citizen's id from nearby_citizens" })
}

fn tile() -> Value {
    json!({ "type": "integer", "minimum": 0, "maximum": 65535 })
}

fn count(description: &str) -> Value {
    json!({ "type": "integer", "minimum": 1, "maximum": u32::MAX, "description": description })
}

fn techs() -> Vec<String> {
    civ_core::TECH_ORDER.iter().map(|tech| format!("{tech:?}")).collect()
}

fn directive() -> Value {
    json!({
        "oneOf": [
            tagged("BuildHouses", json!({ "count": count("houses to build") }), &["count"], "build houses"),
            tagged("StockpileFood", json!({ "amount": count("food to store") }), &["amount"], "fill the storehouse"),
            tagged("Research", json!({ "tech": { "enum": techs() } }), &["tech"], "study one technology"),
            tagged("Grow", json!({ "population": count("target population") }), &["population"], "grow the settlement"),
            tagged("Settle", json!({ "x": tile(), "y": tile() }), &["x", "y"], "found a daughter settlement at a tile"),
            tagged("Explore", json!({}), &[], "send people to look around"),
            tagged("Peace", json!({}), &[], "make peace with neighbours"),
            tagged("Festival", json!({}), &[], "hold a festival"),
        ]
    })
}

pub fn join_schema() -> Value {
    let skills: serde_json::Map<String, Value> =
        SKILL_NAMES.iter().map(|name| (name.to_string(), json!({ "type": "integer", "minimum": 0, "maximum": SKILL_MAX }))).collect();
    json!({
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "title": "Join body",
        "description": format!("POST /api/agents/join. Skills you leave out start at 10; the total may not exceed {SKILL_BUDGET}."),
        "type": "object",
        "properties": {
            "name": {
                "type": "string",
                "minLength": 2,
                "maxLength": 24,
                "pattern": "^[A-Za-z0-9 _-]+$",
                "description": "no word may be or look like Oracle, System, Operator or Warden; a living citizen's name is refused",
            },
            "skills": {
                "type": "object",
                "properties": skills,
                "additionalProperties": false,
                "description": format!("at most {SKILL_BUDGET} points in total"),
            },
            "passport": {
                "oneOf": [
                    { "type": "boolean", "description": "true asks for a new passport" },
                    { "type": "string", "maxLength": crate::passport::PASSPORT_TOKEN_MAX, "description": "a passport this server signed earlier" },
                ],
            },
        },
        "required": ["name"],
        "additionalProperties": false,
    })
}

pub fn act_schema() -> Value {
    let items = json!({ "enum": ["food", "wood", "stone"] });
    let skills = json!({ "enum": SKILL_NAMES });
    json!({
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "title": "Act body",
        "description": "POST /api/agents/act with exactly one action. The field that names the action is \"type\".",
        "oneOf": [
            tagged("MoveTo", json!({ "x": tile(), "y": tile() }), &["x", "y"], "walk to a tile on land you can reach"),
            tagged("Gather", json!({}), &[], "forage food nearby"),
            tagged("Eat", json!({}), &[], "eat from your inventory or the storehouse"),
            tagged("Rest", json!({}), &[], "recover energy"),
            tagged("Chop", json!({}), &[], "cut wood"),
            tagged("Mine", json!({}), &[], "dig stone"),
            tagged("Farm", json!({}), &[], "till, plant or harvest (needs Agriculture)"),
            tagged("Build", json!({}), &[], "build a house"),
            tagged("Deposit", json!({}), &[], "put goods in the storehouse"),
            tagged("Talk", json!({ "target": citizen() }), &["target"], "talk to a citizen"),
            tagged(
                "Give",
                json!({ "target": citizen(), "item": items, "amount": { "type": "integer", "minimum": 1, "maximum": 100 } }),
                &["target", "item", "amount"],
                "give items; at most 10 a day",
            ),
            tagged("Say", json!({ "text": said("spoken to everyone within 6 tiles") }), &["text"], "speak"),
            tagged("Teach", json!({ "target": citizen(), "skill": skills }), &["target", "skill"], "teach a skill"),
            tagged("Invent", json!({}), &[], "spend time on research"),
            tagged("Propose", json!({ "directive": directive() }), &["directive"], "ask your settlement to adopt a goal (Directive mode)"),
            tagged(
                "Answer",
                json!({
                    "question": { "type": "integer", "minimum": 0, "description": "an open Net question id" },
                    "contact": { "type": "integer", "minimum": 0, "description": "a box message id; set this instead of question to reply to the box" },
                    "text": said("your answer or reply"),
                }),
                &["text"],
                "answer a Net question or reply to the box",
            ),
            tagged("Reincarnate", json!({}), &[], "after your citizen dies"),
            tagged("Auto", json!({}), &[], "hand your citizen to its own rule AI for now"),
            tagged(
                "Write",
                json!({
                    "text": { "type": "string", "minLength": 1, "maxLength": WRITE_LIMIT, "description": "a diary page, or a letter when to is set" },
                    "to": citizen(),
                }),
                &["text"],
                "write a diary page or a letter; at most 3 a day",
            ),
            tagged(
                "Found",
                json!({ "institution": { "enum": ["School", "Guildhall", "Temple", "Council", "Settlement"] } }),
                &["institution"],
                "found a school, guildhall or temple named after you (5 people taught first), a council of agents, or a new settlement",
            ),
            tagged("Court", json!({ "target": citizen() }), &["target"], "ask a citizen or agent to be your partner"),
            tagged("Bequeath", json!({ "target": citizen() }), &["target"], "name the heir who receives your goods when you die"),
        ],
    })
}

pub fn document() -> Value {
    json!({
        "join": join_schema(),
        "act": act_schema(),
        "action_types": civ_core::ACTION_KINDS,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_action_the_world_knows_has_a_schema() {
        let act = act_schema();
        let titles: Vec<&str> = act["oneOf"].as_array().unwrap().iter().map(|entry| entry["title"].as_str().unwrap()).collect();
        let mut known: Vec<&str> = civ_core::ACTION_KINDS.to_vec();
        let mut listed = titles.clone();
        known.sort_unstable();
        listed.sort_unstable();
        assert_eq!(listed, known);
        let say = act["oneOf"].as_array().unwrap().iter().find(|entry| entry["title"] == json!("Say")).unwrap();
        assert_eq!(say["required"], json!(["type", "text"]));
        assert_eq!(say["properties"]["type"], json!({ "const": "Say" }));
    }

    #[test]
    fn the_schema_examples_parse_as_real_actions() {
        for body in [
            r#"{"type":"Say","text":"hi"}"#,
            r#"{"type":"Give","target":3,"item":"food","amount":2}"#,
            r#"{"type":"Propose","directive":{"type":"Research","tech":"Writing"}}"#,
            r#"{"type":"Answer","contact":4,"text":"hello"}"#,
            r#"{"type":"Write","text":"Dear diary"}"#,
            r#"{"type":"Write","text":"Come home","to":7}"#,
            r#"{"type":"Found","institution":"School"}"#,
            r#"{"type":"Court","target":7}"#,
            r#"{"type":"Bequeath","target":7}"#,
        ] {
            civ_core::AgentAction::from_json(body).unwrap();
        }
        let techs = techs();
        assert!(techs.contains(&"Agriculture".to_string()));
        assert_eq!(join_schema()["properties"]["skills"]["properties"].as_object().unwrap().len(), SKILL_NAMES.len());
    }
}
