use civ_core::{AlleleQuery, CarrierQuery, Config, GeneOverlayQuery, GenealogyQuery, LOCUS_ORDER, Locus, MapKind, World};

fn grown_world() -> World {
    let mut world = World::new(Config { seed: 21, ..Config::default() });
    world.step_n(720 * 3);
    world
}

#[test]
fn every_child_carries_one_allele_from_each_parent() {
    let world = grown_world();
    let details = world.citizen_details();
    let children: Vec<_> = details.iter().filter(|c| c.parents.len() == 2).collect();
    assert!(children.len() >= 3, "expected births in three years, got {}", children.len());
    let mut checked = 0;
    for child in children {
        let (Some(mother), Some(father)) = (world.inspect(child.parents[0]), world.inspect(child.parents[1])) else {
            continue;
        };
        for (index, gene) in child.dna.iter().enumerate() {
            let from_mother = mother.dna[index].pair.contains(&gene.pair[0]);
            let from_father = father.dna[index].pair.contains(&gene.pair[1]);
            let mutated = |allele: u8, parent: [u8; 2]| parent.iter().any(|p| p.abs_diff(allele) == 1);
            assert!(
                from_mother || mutated(gene.pair[0], mother.dna[index].pair),
                "child {} locus {:?} allele {} not from mother {:?}",
                child.id,
                gene.locus,
                gene.pair[0],
                mother.dna[index].pair
            );
            assert!(from_father || mutated(gene.pair[1], father.dna[index].pair));
        }
        checked += 1;
    }
    assert!(checked > 0);
}

#[test]
fn the_phenotype_follows_the_expressed_alleles() {
    let world = World::new(Config { seed: 5, ..Config::default() });
    for citizen in world.citizen_details() {
        assert_eq!(citizen.dna.len(), 16);
        let bond = &citizen.dna[Locus::Bond.index()];
        assert!((citizen.personality.sociability - bond.value).abs() <= 0.09, "{} vs {}", citizen.personality.sociability, bond.value);
        let mark = &citizen.dna[Locus::Mark.index()];
        assert!(mark.pair.contains(&citizen.mark));
        let blended = 0.6 * citizen.gene_policy.research_vs_food + 0.4 * citizen.culture.research_vs_food;
        assert!((citizen.genome.weights.research_vs_food - blended).abs() < 0.01);
    }
}

#[test]
fn genealogy_and_allele_history_are_served_on_demand() {
    let world = grown_world();
    let child = world.citizen_details().into_iter().find(|c| c.parents.len() == 2).expect("a child");
    let carrier_locus = Locus::Wonder;
    let allele = child.dna[carrier_locus.index()].alleles[0].clone();
    let tree = world
        .genealogy(&GenealogyQuery {
            citizen: child.id,
            up: Some(2),
            down: Some(1),
            carrier: Some(CarrierQuery { locus: "WONDER".to_string(), allele }),
        })
        .expect("a pedigree");
    assert_eq!(tree.root, child.id);
    assert_eq!(tree.loci.len(), 16);
    let root = tree.people.iter().find(|p| p.generation == 0).unwrap();
    assert_eq!(root.carrier, Some(true));
    let parents: Vec<_> = tree.people.iter().filter(|p| p.generation == -1).collect();
    assert_eq!(parents.len(), 2);
    assert!(parents.iter().any(|p| p.carrier == Some(true)));
    assert!(world.genealogy_len() >= world.snapshot().stats.population as usize);
    let history = world.alleles(&AlleleQuery::default());
    assert!(history.years.len() >= 3, "years recorded: {}", history.years.len());
    for year in &history.years {
        for (locus, frequencies) in LOCUS_ORDER.iter().zip(&year.frequencies) {
            let total: f32 = frequencies.iter().sum();
            assert!(year.population == 0 || (total - 1.0).abs() < 0.01, "{locus:?} adds to {total}");
        }
    }
    let overlay = world.gene_overlay(&GeneOverlayQuery { locus: "mark".to_string() }).unwrap();
    assert_eq!(overlay.len(), world.snapshot().stats.population as usize);
    assert!(world.gene_overlay(&GeneOverlayQuery { locus: "nope".to_string() }).is_err());
}

#[test]
fn mutation_rate_is_a_lab_knob() {
    let mut frozen = World::new(Config { seed: 9, map: MapKind::Island, mutation_per_10k: 0, ..Config::default() });
    frozen.step_n(720 * 3);
    for child in frozen.citizen_details().into_iter().filter(|c| c.parents.len() == 2) {
        let (Some(mother), Some(father)) = (frozen.inspect(child.parents[0]), frozen.inspect(child.parents[1])) else {
            continue;
        };
        for (index, gene) in child.dna.iter().enumerate() {
            assert!(mother.dna[index].pair.contains(&gene.pair[0]));
            assert!(father.dna[index].pair.contains(&gene.pair[1]));
        }
    }
}
