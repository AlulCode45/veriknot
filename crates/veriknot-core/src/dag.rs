use crate::model::{CoreError, FlowSpec};
use std::collections::{HashMap, HashSet, VecDeque};

/// Validate DAG invariants (unique nodes, valid edge endpoints, acyclic) and return topological order.
/// Normal nodes are scheduled before `teardown: true` nodes whenever edge dependencies allow.
pub fn validate_and_sort(flow: &FlowSpec) -> Result<Vec<String>, CoreError> {
    let mut node_ids = HashSet::with_capacity(flow.nodes.len());
    let mut in_degree: HashMap<String, usize> = HashMap::with_capacity(flow.nodes.len());
    let mut adj: HashMap<String, Vec<String>> = HashMap::with_capacity(flow.nodes.len());
    let mut is_teardown: HashMap<String, bool> = HashMap::with_capacity(flow.nodes.len());

    for node in &flow.nodes {
        if !node_ids.insert(node.id.clone()) {
            return Err(CoreError::DuplicateNodeId(node.id.clone()));
        }
        in_degree.insert(node.id.clone(), 0);
        adj.insert(node.id.clone(), Vec::new());
        is_teardown.insert(node.id.clone(), node.teardown);
    }

    for edge in &flow.edges {
        if !node_ids.contains(&edge.from) {
            return Err(CoreError::UnknownEdgeNode(edge.from.clone()));
        }
        if !node_ids.contains(&edge.to) {
            return Err(CoreError::UnknownEdgeNode(edge.to.clone()));
        }
        if let Some(neighbors) = adj.get_mut(&edge.from) {
            neighbors.push(edge.to.clone());
        }
        if let Some(deg) = in_degree.get_mut(&edge.to) {
            *deg += 1;
        }
    }

    let mut normal_queue: VecDeque<String> = VecDeque::new();
    let mut teardown_queue: VecDeque<String> = VecDeque::new();
    for n in &flow.nodes {
        if in_degree.get(&n.id).copied().unwrap_or(0) == 0 {
            if n.teardown {
                teardown_queue.push_back(n.id.clone());
            } else {
                normal_queue.push_back(n.id.clone());
            }
        }
    }

    let mut order = Vec::with_capacity(flow.nodes.len());
    while let Some(current) = normal_queue
        .pop_front()
        .or_else(|| teardown_queue.pop_front())
    {
        order.push(current.clone());
        if let Some(neighbors) = adj.get(&current) {
            for next in neighbors {
                if let Some(deg) = in_degree.get_mut(next) {
                    *deg -= 1;
                    if *deg == 0 {
                        if is_teardown.get(next).copied().unwrap_or(false) {
                            teardown_queue.push_back(next.clone());
                        } else {
                            normal_queue.push_back(next.clone());
                        }
                    }
                }
            }
        }
    }

    if order.len() != flow.nodes.len() {
        let cycle_nodes: Vec<String> = flow
            .nodes
            .iter()
            .filter(|n| in_degree.get(&n.id).copied().unwrap_or(0) > 0)
            .map(|n| n.id.clone())
            .collect();
        return Err(CoreError::CycleDetected(cycle_nodes));
    }

    Ok(order)
}
