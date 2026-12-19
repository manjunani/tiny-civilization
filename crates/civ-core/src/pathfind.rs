use crate::terrain::Grid;

const DIRECTIONS: [(i32, i32); 8] = [(0, -1), (1, 0), (0, 1), (-1, 0), (1, -1), (1, 1), (-1, 1), (-1, -1)];

#[derive(Clone, Debug, Default)]
pub(crate) struct Pathfinder {
    stamp: Vec<u32>,
    parent: Vec<u32>,
    queue: Vec<u32>,
    generation: u32,
    pub can_sail: bool,
}

pub(crate) type Route = (usize, Vec<(u16, u16)>);

impl Pathfinder {
    fn reset(&mut self, size: usize) {
        if self.stamp.len() != size || self.generation == u32::MAX {
            self.stamp = vec![0; size];
            self.parent = vec![0; size];
            self.generation = 0;
        }
        self.generation += 1;
        self.queue.clear();
    }

    pub fn search<F: FnMut(usize) -> bool>(
        &mut self,
        grid: &Grid,
        start: (u16, u16),
        max_nodes: usize,
        mut is_goal: F,
    ) -> Option<Route> {
        self.reset(grid.tiles.len());
        let generation = self.generation;
        let start_idx = grid.idx(start.0, start.1);
        self.stamp[start_idx] = generation;
        self.parent[start_idx] = start_idx as u32;
        self.queue.push(start_idx as u32);
        let mut head = 0;
        while head < self.queue.len() {
            let current = self.queue[head] as usize;
            head += 1;
            if is_goal(current) {
                return Some((current, self.trace(grid, start_idx, current)));
            }
            if head > max_nodes {
                break;
            }
            let (cx, cy) = grid.xy(current);
            for (dx, dy) in DIRECTIONS {
                let nx = i32::from(cx) + dx;
                let ny = i32::from(cy) + dy;
                if !grid.walkable_for(nx, ny, self.can_sail) {
                    continue;
                }
                let next = grid.idx(nx as u16, ny as u16);
                if self.stamp[next] == generation {
                    continue;
                }
                self.stamp[next] = generation;
                self.parent[next] = current as u32;
                self.queue.push(next as u32);
            }
        }
        None
    }

    pub fn path_to(&mut self, grid: &Grid, start: (u16, u16), goal: (u16, u16), max_nodes: usize) -> Option<Vec<(u16, u16)>> {
        if !grid.walkable_for(i32::from(goal.0), i32::from(goal.1), self.can_sail) || !grid.same_landmass_for(start, goal, self.can_sail) {
            return None;
        }
        let goal_idx = grid.idx(goal.0, goal.1);
        self.search(grid, start, max_nodes, |idx| idx == goal_idx).map(|(_, path)| path)
    }

    fn trace(&self, grid: &Grid, start: usize, end: usize) -> Vec<(u16, u16)> {
        let mut reversed_steps = Vec::new();
        let mut current = end;
        while current != start {
            reversed_steps.push(grid.xy(current));
            current = self.parent[current] as usize;
        }
        reversed_steps
    }
}
