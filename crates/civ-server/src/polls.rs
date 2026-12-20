use std::collections::BTreeMap;

use civ_core::SkyPower;
use serde::Serialize;
use tokio::time::{Duration, Instant};

use crate::clients::ClientKey;

pub const GENTLE: [SkyPower; 5] = [SkyPower::Rain, SkyPower::ClearSkies, SkyPower::Harvest, SkyPower::Blessing, SkyPower::Festival];
pub const GENTLE_OPTIONS: usize = 3;
pub const METEOR_EVERY: u64 = 6;
pub const METEOR_MIN_VOTERS: u32 = 6;
pub const METEOR_SPECTATOR_SHARE: u32 = 4;
pub const COOLDOWN: Duration = Duration::from_secs(20 * 60);
pub const METEOR_COOLDOWN: Duration = Duration::from_secs(60 * 60);
pub const ANNOUNCE_EVERY: Duration = Duration::from_secs(2);

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct OptionView {
    pub index: usize,
    pub power: SkyPower,
    pub label: String,
    pub votes: u32,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub supermajority: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct PollView {
    pub id: u64,
    pub options: Vec<OptionView>,
    pub seconds_left: u64,
    pub voters: u32,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Outcome {
    pub id: u64,
    pub winner: Option<(SkyPower, u32)>,
    pub voters: u32,
}

struct Poll {
    id: u64,
    options: Vec<SkyPower>,
    votes: Vec<u32>,
    ends: Instant,
    voted: BTreeMap<ClientKey, usize>,
}

pub struct Polls {
    current: Option<Poll>,
    next_at: Instant,
    next_id: u64,
    cooldown: BTreeMap<SkyPower, Instant>,
    dirty: bool,
    last_announce: Option<Instant>,
}

impl Polls {
    pub fn new(now: Instant, every: Duration) -> Polls {
        Polls { current: None, next_at: now + every, next_id: 0, cooldown: BTreeMap::new(), dirty: false, last_announce: None }
    }

    fn cooled(&self, power: SkyPower, now: Instant) -> bool {
        self.cooldown.get(&power).is_none_or(|until| now >= *until)
    }

    pub fn due(&self, now: Instant) -> bool {
        self.current.is_none() && now >= self.next_at
    }

    pub fn open(&mut self, now: Instant, length: Duration) -> PollView {
        self.next_id += 1;
        let id = self.next_id;
        let start = (id as usize) % GENTLE.len();
        let mut options: Vec<SkyPower> =
            (0..GENTLE.len()).map(|i| GENTLE[(start + i) % GENTLE.len()]).filter(|p| self.cooled(*p, now)).take(GENTLE_OPTIONS).collect();
        if id % METEOR_EVERY == 0 && self.cooled(SkyPower::Meteor, now) {
            options.push(SkyPower::Meteor);
        }
        if options.is_empty() {
            options.push(SkyPower::Rain);
        }
        let votes = vec![0; options.len()];
        self.current = Some(Poll { id, options, votes, ends: now + length, voted: BTreeMap::new() });
        self.dirty = false;
        self.last_announce = Some(now);
        self.view(now).unwrap_or(PollView { id, options: Vec::new(), seconds_left: 0, voters: 0 })
    }

    pub fn view(&self, now: Instant) -> Option<PollView> {
        let poll = self.current.as_ref()?;
        Some(PollView {
            id: poll.id,
            options: poll
                .options
                .iter()
                .enumerate()
                .map(|(index, power)| OptionView {
                    index,
                    power: *power,
                    label: power.label().to_string(),
                    votes: poll.votes[index],
                    supermajority: *power == SkyPower::Meteor,
                })
                .collect(),
            seconds_left: poll.ends.saturating_duration_since(now).as_secs(),
            voters: poll.voted.len() as u32,
        })
    }

    pub fn vote(&mut self, client: ClientKey, poll: u64, option: usize, now: Instant) -> Result<(), String> {
        let current = self.current.as_mut().ok_or_else(|| "no poll is open".to_string())?;
        if current.id != poll {
            return Err(format!("poll {poll} is not the open poll ({})", current.id));
        }
        if now >= current.ends {
            return Err("this poll has closed".to_string());
        }
        if option >= current.options.len() {
            return Err(format!("poll {poll} has {} options", current.options.len()));
        }
        if current.voted.contains_key(&client) {
            return Err("one vote per address per poll".to_string());
        }
        current.voted.insert(client, option);
        current.votes[option] += 1;
        self.dirty = true;
        Ok(())
    }

    pub fn take_announce(&mut self, now: Instant) -> bool {
        if !self.dirty || self.current.is_none() || self.last_announce.is_some_and(|last| now.saturating_duration_since(last) < ANNOUNCE_EVERY) {
            return false;
        }
        self.dirty = false;
        self.last_announce = Some(now);
        true
    }

    pub fn close_if_due(&mut self, now: Instant, every: Duration, spectators: usize) -> Option<Outcome> {
        if self.current.as_ref().is_none_or(|poll| now < poll.ends) {
            return None;
        }
        let poll = self.current.take()?;
        self.next_at = now + every;
        let voters: u32 = poll.votes.iter().sum();
        let mut ranked: Vec<usize> = (0..poll.options.len()).collect();
        ranked.sort_by_key(|&i| (std::cmp::Reverse(poll.votes[i]), i));
        let winner = ranked.into_iter().filter(|&i| poll.votes[i] > 0).find(|&i| {
            poll.options[i] != SkyPower::Meteor || meteor_carries(poll.votes[i], voters, spectators)
        });
        let winner = winner.map(|i| (poll.options[i], poll.votes[i]));
        if let Some((power, _)) = winner {
            let rest = if power == SkyPower::Meteor { METEOR_COOLDOWN } else { COOLDOWN };
            self.cooldown.insert(power, now + rest);
        }
        Some(Outcome { id: poll.id, winner, voters })
    }
}

fn meteor_carries(votes: u32, voters: u32, spectators: usize) -> bool {
    let watching = u32::try_from(spectators).unwrap_or(u32::MAX);
    voters >= METEOR_MIN_VOTERS && votes * 3 >= voters * 2 && votes.saturating_mul(METEOR_SPECTATOR_SHARE) >= watching
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::{IpAddr, Ipv4Addr};

    fn client(n: u8) -> ClientKey {
        ClientKey::from_ip(IpAddr::V4(Ipv4Addr::new(10, 0, 0, n)))
    }

    #[tokio::test(start_paused = true)]
    async fn one_vote_per_address_and_the_plurality_wins() {
        let now = Instant::now();
        let mut polls = Polls::new(now, Duration::from_secs(60));
        assert!(!polls.due(now));
        assert!(polls.due(now + Duration::from_secs(60)));
        let view = polls.open(now, Duration::from_secs(30));
        assert_eq!(view.options.len(), 3);
        assert!(view.options.iter().all(|o| o.power != SkyPower::Meteor));
        polls.vote(client(1), view.id, 0, now).unwrap();
        assert!(polls.vote(client(1), view.id, 1, now).unwrap_err().contains("one vote"));
        polls.vote(client(2), view.id, 1, now).unwrap();
        polls.vote(client(3), view.id, 1, now).unwrap();
        assert!(polls.vote(client(4), view.id + 1, 0, now).is_err());
        assert!(polls.vote(client(4), view.id, 9, now).is_err());
        assert!(polls.close_if_due(now, Duration::from_secs(60), 3).is_none());
        let outcome = polls.close_if_due(now + Duration::from_secs(31), Duration::from_secs(60), 3).unwrap();
        assert_eq!(outcome.winner, Some((view.options[1].power, 2)));
        assert_eq!(outcome.voters, 3);
        let next = polls.open(now + Duration::from_secs(120), Duration::from_secs(30));
        assert!(!next.options.iter().any(|o| o.power == view.options[1].power), "the winner cools down");
    }

    #[tokio::test(start_paused = true)]
    async fn a_falling_star_needs_a_supermajority_and_comes_rarely() {
        let now = Instant::now();
        let mut polls = Polls::new(now, Duration::from_secs(1));
        let mut meteor_poll = None;
        for round in 0..METEOR_EVERY {
            let at = now + Duration::from_secs(round * 100);
            let view = polls.open(at, Duration::from_secs(10));
            let has_meteor = view.options.iter().any(|o| o.power == SkyPower::Meteor);
            assert_eq!(has_meteor, view.id % METEOR_EVERY == 0, "poll {}", view.id);
            if has_meteor {
                meteor_poll = Some((view, at));
                break;
            }
            polls.close_if_due(at + Duration::from_secs(11), Duration::from_secs(1), 5);
        }
        let (view, at) = meteor_poll.expect("one poll in six offers the falling star");
        let meteor = view.options.iter().position(|o| o.power == SkyPower::Meteor).unwrap();
        let other = (meteor + 1) % view.options.len();
        polls.vote(client(1), view.id, meteor, at).unwrap();
        polls.vote(client(2), view.id, meteor, at).unwrap();
        polls.vote(client(3), view.id, other, at).unwrap();
        polls.vote(client(4), view.id, other, at).unwrap();
        polls.vote(client(5), view.id, meteor, at).unwrap();
        let outcome = polls.close_if_due(at + Duration::from_secs(11), Duration::from_secs(1), 5).unwrap();
        assert_eq!(outcome.winner, Some((view.options[other].power, 2)), "3 of 5 is short of two thirds");
    }

    #[test]
    fn a_falling_star_needs_enough_of_the_watchers() {
        assert!(!meteor_carries(3, 3, 3), "three addresses are too few");
        assert!(meteor_carries(6, 6, 20));
        assert!(!meteor_carries(6, 6, 30), "six of thirty watchers is under a quarter");
        assert!(meteor_carries(8, 9, 30));
        assert!(!meteor_carries(5, 9, 10), "five of nine is short of two thirds");
    }
}
