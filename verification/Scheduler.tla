---------------------------- MODULE Scheduler ----------------------------
EXTENDS Naturals, Sequences, FiniteSets

\* One key. A second item can run independently while three A calls compete.
Item == <<"A", "B", "A", "A">>
Calls == 1..Len(Item)
VARIABLES policy, issued, phase, disposed, pending, errors
Vars == <<policy, issued, phase, disposed, pending, errors>>
Open == {j \in Calls : phase[j] \in {"running", "waiting"}}
Failures(i) == {j \in Calls : Item[j] = Item[i] /\ phase[j] = "error"}
Active(i) == {j \in Calls : Item[j] = Item[i] /\ phase[j] = "running"}
Waiting(i) == {j \in Calls : Item[j] = Item[i] /\ phase[j] = "waiting"}

Init ==
    /\ policy \in {"latest", "ignore", "parallel", "queue"}
    /\ issued = 0
    /\ disposed = FALSE
    /\ pending = 0
    /\ errors = 0
    /\ phase = [i \in Calls |-> "new"]

Start ==
    /\ ~disposed
    /\ issued < Len(Item)
    /\ LET i == issued + 1
           busy == Active(i) # {}
           disposition == CASE policy = "ignore" /\ busy -> "ignored"
                            [] policy = "queue" /\ busy -> "waiting"
                            [] OTHER -> "running"
       IN /\ issued' = i
          /\ pending' = IF busy /\ policy \in {"ignore", "latest"} THEN pending ELSE pending + 1
          /\ errors' = IF busy THEN errors ELSE errors - Cardinality(Failures(i))
          /\ phase' = [j \in Calls |->
               IF j = i THEN disposition
               ELSE IF ~busy /\ j \in Failures(i) THEN "cleared"
               ELSE IF policy = "latest" /\ j \in Active(i) THEN "superseded"
               ELSE phase[j]]
    /\ UNCHANGED <<policy, disposed>>

Finish(i, result) ==
    /\ phase[i] = "running"
    /\ LET first == {j \in Waiting(i) : \A k \in Waiting(i) : j <= k}
       IN /\ pending' = pending - 1
          /\ errors' = IF result = "error" /\ first = {} THEN errors + 1 ELSE errors
          /\ phase' = [j \in Calls |->
               IF j = i THEN (IF result = "error" /\ first # {} THEN "cleared" ELSE result)
               ELSE IF j \in first THEN "running" ELSE phase[j]]
    /\ UNCHANGED <<policy, issued, disposed>>

Reset(item) ==
    /\ ~disposed
    /\ LET affected == {j \in Calls : Item[j] = item}
           active == Open \cap affected
           failed == {j \in affected : phase[j] = "error"}
       IN /\ \E j \in affected : phase[j] \in {"running", "waiting", "error", "success"}
          /\ pending' = pending - Cardinality(active)
          /\ errors' = errors - Cardinality(failed)
          /\ phase' = [j \in Calls |->
               IF j \in active THEN "cancelled"
               ELSE IF j \in affected /\ phase[j] \in {"error", "success"} THEN "cleared"
               ELSE phase[j]]
    /\ UNCHANGED <<policy, issued, disposed>>

Dispose ==
    /\ ~disposed
    /\ disposed' = TRUE
    /\ pending' = 0
    /\ errors' = 0
    /\ phase' = [i \in Calls |-> IF i \in Open THEN "cancelled"
                     ELSE IF phase[i] = "error" THEN "cleared" ELSE phase[i]]
    /\ UNCHANGED <<policy, issued>>

Done ==
    /\ (disposed \/ issued = Len(Item))
    /\ \A i \in Calls : phase[i] \notin {"running", "waiting"}
    /\ UNCHANGED Vars

Next == Dispose \/ Start \/ (\E item \in {"A", "B"} : Reset(item))
        \/ (\E i \in Calls, r \in {"success", "error"} : Finish(i, r)) \/ Done

\* Call 2 is the only request for B. A must never block, replace or skip it.
Counts == pending = Cardinality(Open) /\ errors = Cardinality({j \in Calls : phase[j] = "error"})
Cancelled == disposed => Open = {} /\ errors = 0
IndependentItem == issued >= 2 => phase[2] \in {"running", "success", "error", "cleared", "cancelled"}
Exclusive == policy # "parallel" => \A i \in Calls : Cardinality(Active(i)) <= 1
ValidOutcomes == \A i \in 1..issued :
    /\ (phase[i] = "ignored" => policy = "ignore" /\
           \E j \in 1..(i-1) : Item[j] = Item[i] /\ phase[j] # "ignored")
    /\ (phase[i] = "superseded" => policy = "latest" /\
           \E j \in (i+1)..issued : Item[j] = Item[i])
    /\ (phase[i] = "waiting" => policy = "queue")
NoDrops == policy \in {"queue", "parallel"} =>
    \A i \in 1..issued : phase[i] \in {"running", "waiting", "success", "error", "cancelled", "cleared"}
ParallelStarts == policy = "parallel" => \A i \in Calls : Waiting(i) = {}
LatestWins == policy = "latest" =>
    \A i \in 1..issued : phase[i] = "running" =>
        \A j \in 1..issued : Item[i] = Item[j] => j <= i
QueueOrder == policy = "queue" =>
    \A i \in 1..issued :
        /\ (phase[i] = "waiting" => Active(i) # {})
        /\ (phase[i] \in {"running", "success", "error", "cleared"} =>
               \A j \in 1..(i-1) : Item[j] = Item[i] => phase[j] \in {"success", "error", "cleared", "cancelled"})
=============================================================================
