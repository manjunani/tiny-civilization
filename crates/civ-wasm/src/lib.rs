use std::cell::RefCell;

use civ_core::origin::{FieldKind, OriginConfig, OriginWorld};
use civ_core::cosmos::UniverseParent;
use civ_core::{AlleleQuery, CAPSULE_BYTES, Capsule, Command, Config, GeneOverlayQuery, GenealogyQuery, TraceQuery, TraceStatsQuery, World};

const SLOTS: usize = 3;

struct Module {
    world: Option<World>,
    origin: Option<OriginWorld>,
    slots: [Option<World>; SLOTS],
    output: Vec<u8>,
    error: String,
}

thread_local! {
    static MODULE: RefCell<Module> = const {
        RefCell::new(Module { world: None, origin: None, slots: [None, None, None], output: Vec::new(), error: String::new() })
    };
}

fn slot_index(slot: u32) -> Option<usize> {
    let index = slot.checked_sub(1)? as usize;
    (index < SLOTS).then_some(index)
}

fn parse_config(input: &[u8]) -> Result<Config, String> {
    if input.iter().all(u8::is_ascii_whitespace) {
        Ok(Config::default())
    } else {
        serde_json::from_slice(input).map_err(|error| error.to_string())
    }
}

fn parse_origin_config(input: &[u8]) -> Result<OriginConfig, String> {
    if input.iter().all(u8::is_ascii_whitespace) {
        Ok(OriginConfig::default())
    } else {
        serde_json::from_slice(input).map_err(|error| error.to_string())
    }
}

fn apply_command(world: Option<&mut World>, input: &[u8]) -> Result<(), String> {
    let command: Command = serde_json::from_slice(input).map_err(|error| error.to_string())?;
    match world {
        Some(world) => world.apply(command),
        None => Err("no world in this slot".to_string()),
    }
}

fn with_module<R>(action: impl FnOnce(&mut Module) -> R) -> R {
    MODULE.with(|cell| action(&mut cell.borrow_mut()))
}

fn emit(module: &mut Module, bytes: Vec<u8>) -> *const u8 {
    module.output = bytes;
    module.output.as_ptr()
}

fn json_or_null(result: serde_json::Result<Vec<u8>>) -> Vec<u8> {
    result.unwrap_or_else(|_| b"null".to_vec())
}

fn read_input<'a>(ptr: *const u8, len: u32) -> &'a [u8] {
    if ptr.is_null() || len == 0 {
        return &[];
    }
    unsafe { std::slice::from_raw_parts(ptr, len as usize) }
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_alloc(len: u32) -> *mut u8 {
    let buffer = vec![0u8; len as usize].into_boxed_slice();
    Box::into_raw(buffer) as *mut u8
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_free(ptr: *mut u8, len: u32) {
    if ptr.is_null() {
        return;
    }
    unsafe {
        drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len as usize)));
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_init(config_ptr: *const u8, config_len: u32) -> i32 {
    let input = read_input(config_ptr, config_len);
    let parsed = parse_config(input);
    with_module(|module| match parsed {
        Ok(config) => {
            module.world = Some(World::new(config));
            module.slots = [None, None, None];
            0
        }
        Err(error) => {
            module.error = error;
            -1
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_step(n: u32) {
    with_module(|module| {
        sync_linked(module);
        if let Some(world) = module.world.as_mut() {
            world.step_n(n);
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_terrain() -> *const u8 {
    with_module(|module| match module.world.as_ref().map(World::terrain) {
        Some(terrain) => emit(module, json_or_null(serde_json::to_vec(&terrain))),
        None => emit(module, b"null".to_vec()),
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_frame() -> *const u8 {
    with_module(|module| match module.world.as_mut().map(World::frame) {
        Some(frame) => emit(module, json_or_null(serde_json::to_vec(&frame))),
        None => emit(module, b"null".to_vec()),
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_inspect(citizen_id: u32) -> *const u8 {
    with_module(|module| match module.world.as_ref().and_then(|world| world.inspect(citizen_id)) {
        Some(detail) => emit(module, json_or_null(serde_json::to_vec(&detail))),
        None => emit(module, b"null".to_vec()),
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_command(ptr: *const u8, len: u32) -> i32 {
    let input = read_input(ptr, len);
    let parsed: Result<Command, String> = serde_json::from_slice(input).map_err(|error| error.to_string());
    with_module(|module| {
        sync_linked(module);
        let outcome = match (parsed, module.world.as_mut()) {
            (Ok(command), Some(world)) => world.apply(command),
            (Err(error), _) => Err(error),
            (_, None) => Err("world is not initialised; call tc_init first".to_string()),
        };
        match outcome {
            Ok(()) => 0,
            Err(error) => {
                module.error = error;
                -1
            }
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_chronicle() -> *const u8 {
    with_module(|module| match module.world.as_ref().map(World::chronicle) {
        Some(entries) => emit(module, json_or_null(serde_json::to_vec(&entries))),
        None => emit(module, b"[]".to_vec()),
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_story() -> *const u8 {
    with_module(|module| match module.world.as_ref().map(World::story) {
        Some(story) => emit(module, json_or_null(serde_json::to_vec(&story))),
        None => emit(module, b"null".to_vec()),
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_capsule() -> *const u8 {
    with_module(|module| match module.world.as_ref().and_then(World::capsule) {
        Some(capsule) => emit(module, json_or_null(serde_json::to_vec(&capsule))),
        None => {
            module.error = "no capsule yet: the world has not reached an ending".to_string();
            emit(module, b"null".to_vec())
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_capsule_import(ptr: *const u8, len: u32) -> i32 {
    let input = read_input(ptr, len);
    let parsed: Result<Capsule, String> = if input.len() > CAPSULE_BYTES {
        Err(format!("capsule file is {} bytes; at most {CAPSULE_BYTES}", input.len()))
    } else {
        serde_json::from_slice(input).map_err(|error| format!("not a capsule file: {error}"))
    };
    with_module(|module| {
        let outcome = match (parsed, module.world.as_mut()) {
            (Ok(capsule), Some(world)) => world.apply(Command::OpenCapsule { capsule }),
            (Err(error), _) => Err(error),
            (_, None) => Err("world is not initialised; call tc_init first".to_string()),
        };
        match outcome {
            Ok(()) => 0,
            Err(error) => {
                module.error = error;
                -1
            }
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_run_headless(config_ptr: *const u8, config_len: u32, years: u32) -> *const u8 {
    let input = read_input(config_ptr, config_len);
    let parsed = parse_config(input);
    let result = parsed.map(|config| World::headless(config, years.min(400)));
    with_module(|module| match result {
        Ok(result) => emit(module, json_or_null(serde_json::to_vec(&result))),
        Err(error) => {
            module.error = error;
            emit(module, b"null".to_vec())
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_fork() -> u32 {
    with_module(|module| {
        let Some(world) = module.world.as_ref() else {
            module.error = "world is not initialised; call tc_init first".to_string();
            return 0;
        };
        match module.slots.iter().position(Option::is_none) {
            Some(index) => {
                let mut fork = world.clone();
                fork.set_parent(UniverseParent { seed: world.config().seed, slot: index as u32 + 1, tick: world.tick() });
                module.slots[index] = Some(fork);
                sync_linked(module);
                index as u32 + 1
            }
            None => {
                module.error = "all fork slots are in use".to_string();
                0
            }
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_slot_step(slot: u32, n: u32) {
    with_module(|module| {
        sync_linked(module);
        if let Some(world) = slot_index(slot).and_then(|index| module.slots[index].as_mut()) {
            world.step_n(n);
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_slot_frame(slot: u32) -> *const u8 {
    with_module(|module| match slot_index(slot).and_then(|index| module.slots[index].as_mut()).map(World::frame) {
        Some(frame) => emit(module, json_or_null(serde_json::to_vec(&frame))),
        None => emit(module, b"null".to_vec()),
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_slot_command(slot: u32, ptr: *const u8, len: u32) -> i32 {
    let input = read_input(ptr, len);
    with_module(|module| {
        sync_linked(module);
        let world = slot_index(slot).and_then(|index| module.slots[index].as_mut());
        match apply_command(world, input) {
            Ok(()) => 0,
            Err(error) => {
                module.error = error;
                -1
            }
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_slot_drop(slot: u32) {
    with_module(|module| {
        if let Some(index) = slot_index(slot) {
            module.slots[index] = None;
        }
        sync_linked(module);
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_error() -> *const u8 {
    with_module(|module| {
        let bytes = module.error.clone().into_bytes();
        emit(module, bytes)
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_out_len() -> u32 {
    with_module(|module| module.output.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_origin_init(config_ptr: *const u8, config_len: u32) -> i32 {
    let input = read_input(config_ptr, config_len);
    let built = parse_origin_config(input).and_then(OriginWorld::new);
    with_module(|module| match built {
        Ok(origin) => {
            module.origin = Some(origin);
            0
        }
        Err(error) => {
            module.error = error;
            -1
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_origin_step(ticks: u32) {
    with_module(|module| {
        if let Some(origin) = module.origin.as_mut() {
            origin.step_n(ticks);
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_origin_terrain() -> *const u8 {
    with_module(|module| match module.origin.as_ref().map(OriginWorld::terrain) {
        Some(terrain) => emit(module, json_or_null(serde_json::to_vec(&terrain))),
        None => emit(module, b"null".to_vec()),
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_origin_frame() -> *const u8 {
    with_module(|module| match module.origin.as_mut().map(OriginWorld::frame_bytes) {
        Some(bytes) => emit(module, bytes),
        None => emit(module, Vec::new()),
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_origin_inspect(x: u32, y: u32) -> *const u8 {
    with_module(|module| match module.origin.as_ref().and_then(|origin| origin.inspect(x, y)) {
        Some(detail) => emit(module, json_or_null(serde_json::to_vec(&detail))),
        None => emit(module, b"null".to_vec()),
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_origin_tree() -> *const u8 {
    with_module(|module| match module.origin.as_ref().map(OriginWorld::tree) {
        Some(tree) => emit(module, json_or_null(serde_json::to_vec(&tree))),
        None => emit(module, b"null".to_vec()),
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_origin_fields(kind_ptr: *const u8, kind_len: u32) -> *const u8 {
    let kind = if kind_len == 0 {
        FieldKind::from_code(kind_ptr as usize as u32)
    } else {
        std::str::from_utf8(read_input(kind_ptr, kind_len)).ok().and_then(FieldKind::parse)
    };
    with_module(|module| match (module.origin.as_ref(), kind) {
        (Some(origin), Some(kind)) => {
            let grid = origin.field(kind);
            emit(module, grid)
        }
        (None, _) => {
            module.error = "origin world is not initialised; call tc_origin_init first".to_string();
            emit(module, Vec::new())
        }
        (_, None) => {
            module.error = "unknown field kind; use light, chemistry or detritus".to_string();
            emit(module, Vec::new())
        }
    })
}

fn parse_or_default<T: serde::de::DeserializeOwned + Default>(input: &[u8]) -> Result<T, String> {
    if input.iter().all(u8::is_ascii_whitespace) {
        Ok(T::default())
    } else {
        serde_json::from_slice(input).map_err(|error| error.to_string())
    }
}

fn world_json<Q, R, F>(ptr: *const u8, len: u32, read: F) -> *const u8
where
    Q: serde::de::DeserializeOwned + Default,
    R: serde::Serialize,
    F: FnOnce(&World, &Q) -> R,
{
    let parsed: Result<Q, String> = parse_or_default(read_input(ptr, len));
    with_module(|module| match (parsed, module.world.as_ref()) {
        (Ok(query), Some(world)) => {
            let value = read(world, &query);
            emit(module, json_or_null(serde_json::to_vec(&value)))
        }
        (Err(error), _) => {
            module.error = error;
            emit(module, b"null".to_vec())
        }
        (_, None) => {
            module.error = "world is not initialised; call tc_init first".to_string();
            emit(module, b"null".to_vec())
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_trace_pin(citizen: u32) -> i32 {
    with_module(|module| match module.world.as_mut().map(|world| world.trace_pin(citizen)) {
        Some(Ok(())) => 0,
        Some(Err(error)) => {
            module.error = error;
            -1
        }
        None => {
            module.error = "world is not initialised; call tc_init first".to_string();
            -1
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_trace_unpin(citizen: u32) -> i32 {
    with_module(|module| match module.world.as_mut() {
        Some(world) => i32::from(world.trace_unpin(citizen)),
        None => -1,
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_trace_enable(enabled: u32) -> i32 {
    with_module(|module| match module.world.as_mut() {
        Some(world) => {
            world.set_tracing(enabled != 0);
            0
        }
        None => -1,
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_trace_query(ptr: *const u8, len: u32) -> *const u8 {
    world_json(ptr, len, |world, query: &TraceQuery| world.trace_query(query))
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_trace_stats(ptr: *const u8, len: u32) -> *const u8 {
    world_json(ptr, len, |world, query: &TraceStatsQuery| world.trace_stats(query))
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_genealogy(ptr: *const u8, len: u32) -> *const u8 {
    world_json(ptr, len, |world, query: &GenealogyQuery| world.genealogy(query))
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_alleles(ptr: *const u8, len: u32) -> *const u8 {
    world_json(ptr, len, |world, query: &AlleleQuery| world.alleles(query))
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_gene_overlay(ptr: *const u8, len: u32) -> *const u8 {
    world_json(ptr, len, |world, query: &GeneOverlayQuery| world.gene_overlay(query).ok())
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_dna_table() -> *const u8 {
    with_module(|module| emit(module, json_or_null(serde_json::to_vec(&civ_core::dna_table()))))
}

#[derive(serde::Deserialize, Default)]
#[serde(default)]
struct ContactQuery {
    since: u64,
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_contact(ptr: *const u8, len: u32) -> *const u8 {
    world_json(ptr, len, |world, query: &ContactQuery| world.contact_since(query.since))
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_first_page() -> *const u8 {
    with_module(|module| emit(module, json_or_null(serde_json::to_vec(&civ_core::FIRST_PAGE[..]))))
}

const RUN_YEARS_CAP: u32 = 400;
const TYPE_FOUR: u8 = 4;

fn sync_linked(module: &mut Module) {
    let linked = module.world.iter().chain(module.slots.iter().flatten()).filter(|world| world.kardashev().tier >= TYPE_FOUR).count() as u32;
    let linked = linked.max(1);
    if let Some(world) = module.world.as_mut() {
        world.set_linked(linked);
    }
    for world in module.slots.iter_mut().flatten() {
        world.set_linked(linked);
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_cosmos() -> *const u8 {
    with_module(|module| {
        match module.world.as_mut().map(World::cosmos) {
            Some(view) => emit(module, json_or_null(serde_json::to_vec(&view))),
            None => emit(module, Vec::new()),
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_cosmos_static(kind_ptr: *const u8, kind_len: u32) -> *const u8 {
    let kind = if kind_len == 0 {
        match kind_ptr as usize {
            0 => Some("bodies"),
            1 => Some("stars"),
            _ => None,
        }
    } else {
        std::str::from_utf8(read_input(kind_ptr, kind_len)).ok().map(str::trim).and_then(|text| match text {
            "bodies" => Some("bodies"),
            "stars" => Some("stars"),
            _ => None,
        })
    };
    with_module(|module| match kind {
        Some("bodies") => emit(module, json_or_null(serde_json::to_vec(&World::cosmos_bodies()))),
        Some(_) => {
            let seed = module.world.as_ref().map_or_else(|| Config::default().seed, |world| world.config().seed);
            emit(module, civ_core::cosmos::star_table(seed))
        }
        None => {
            module.error = "unknown static kind; use bodies or stars".to_string();
            emit(module, Vec::new())
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_cosmos_frame() -> *const u8 {
    with_module(|module| match module.world.as_mut().map(World::cosmos_frame) {
        Some(bytes) => emit(module, bytes),
        None => emit(module, Vec::new()),
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_cosmos_step(turns: u32) {
    with_module(|module| {
        sync_linked(module);
        if let Some(world) = module.world.as_mut() {
            world.cosmos_step(turns);
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_slot_cosmos_step(slot: u32, turns: u32) {
    with_module(|module| {
        sync_linked(module);
        if let Some(world) = slot_index(slot).and_then(|index| module.slots[index].as_mut()) {
            world.cosmos_step(turns);
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_universe_summary() -> *const u8 {
    with_module(|module| {
        match module.world.as_ref().map(World::universe_summary) {
            Some(summary) => emit(module, json_or_null(serde_json::to_vec(&summary))),
            None => emit(module, b"null".to_vec()),
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_run_eons(config_ptr: *const u8, config_len: u32, years: u32, turns: u32) -> *const u8 {
    let input = read_input(config_ptr, config_len);
    let result = parse_config(input).map(|config| World::run_eons(config, years.min(RUN_YEARS_CAP), turns));
    with_module(|module| match result {
        Ok(summary) => emit(module, json_or_null(serde_json::to_vec(&summary))),
        Err(error) => {
            module.error = error;
            emit(module, b"null".to_vec())
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn tc_slot_cosmos(slot: u32) -> *const u8 {
    with_module(|module| {
        match slot_index(slot).and_then(|index| module.slots[index].as_mut()).map(World::cosmos) {
            Some(view) => emit(module, json_or_null(serde_json::to_vec(&view))),
            None => emit(module, Vec::new()),
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn linked() -> u32 {
        with_module(|module| module.world.as_ref().map_or(0, World::linked))
    }

    #[test]
    fn reading_the_cosmos_never_changes_the_linked_count() {
        assert_eq!(tc_init(std::ptr::null(), 0), 0);
        with_module(|module| module.world.as_mut().unwrap().set_linked(7));
        let _ = tc_cosmos();
        let _ = tc_universe_summary();
        let _ = tc_slot_cosmos(1);
        assert_eq!(linked(), 7, "a read call changed world state");
        tc_step(1);
        assert_eq!(linked(), 1, "a step syncs the linked count");
        assert_eq!(tc_fork(), 1);
        with_module(|module| module.slots[0].as_mut().unwrap().set_linked(5));
        tc_slot_cosmos_step(1, 1);
        assert_eq!(with_module(|module| module.slots[0].as_ref().unwrap().linked()), 1);
        tc_slot_cosmos_step(9, 1);
        tc_slot_drop(1);
    }
}
