package require Tcl 8.6
package require tcltest 2
namespace import ::tcltest::test

set adapter [file join [file dirname [info script]] lab-results.mjs]
foreach line [split [exec node $adapter] "\n"] {
    set fields [split [string trimright $line "\r"] "\t"]
    set samples([lindex $fields 0]) [lrange $fields 1 end]
}

proc pair {id} {
    global samples
    upvar 1 a a b b
    array unset a
    array unset b
    array set a $samples(${id}A)
    array set b $samples(${id}B)
}

foreach key [lsort [array names samples]] {
    test accounting-$key "Each generated packet terminates once and queues drain: $key" -body {
        array unset counts
        array set counts $samples($key)
        expr {$counts(sent) > 0 && $counts(sent) == $counts(received) + $counts(lost)
            && $counts(sent) == $counts(terminals) && $counts(sent) == $counts(unique)
            && !$counts(unordered) && !$counts(waiting) && !$counts(flying)
            && $counts(end) >= $counts(drain)}
    } -result 1
}

test voice-1 {EF priority protects voice without increasing the egress rate} -body {
    pair 0
    expr {$a(sent0) == 250 && $b(sent0) == 250 && $a(sent1) == 5000 && $b(sent1) == 5000
        && $a(rx0) < 250 && $b(rx0) == 250 && $b(delay0) < 5 && $a(delay0) > 50}
} -result 1

test bypass-1 {Enabling policy replaces baseline FIFO-only loss with ingress metering and marking} -body {
    pair 1
    expr {!$a(police) && !$a(marked) && $a(tail) > 0 && $b(police) > 0 && $b(marked) >= $b(rx0)}
} -result 1

test sp-1 {Strict priority starves bulk during contention; equal WRR weights serve both} -body {
    pair 2
    expr {!$a(tx1) && $a(rx1) > 0 && $b(tx1) > 0 && abs($b(tx0)-$b(tx1)) <= 1}
} -result 1

test wrr-1 {Equal sizes: 1:1 and 3:1 WRR differ by at most one partial visit} -body {
    pair 3
    expr {$a(tx1) > 0 && $b(tx1) > 0 && abs($a(tx0)-$a(tx1)) <= 1
        && abs($b(tx0)-3*$b(tx1)) <= 3}
} -result 1

test conditioning-1 {A shaper delays rather than policing but its finite queue can overflow} -body {
    pair 4
    expr {$a(police) > 0 && !$a(shaped) && !$b(police) && $b(shaped) > 0
        && $b(tail) > 0 && $b(delay1) > $a(delay1)}
} -result 1

test wred-1 {Early and forced WRED actions are distinct from tail drops} -body {
    pair 5
    expr {$a(tail) == $a(lost) && $a(peak) == 64 && !$a(early) && !$a(forced)
        && $b(early) > 0 && $b(forced) > 0 && $b(peak) < 64 && $b(rx0) < $a(rx0)}
} -result 1

test mapping-1 {DSCP and PCP select opposite queues for the same tagged streams} -body {
    pair 6
    list $a(queue0) $a(queue1) $b(queue0) $b(queue1)
} -result {0 1 1 0}

test trust-1 {Trust changes internal priority, not the wire marking} -body {
    pair 7
    expr {$a(queue0) == 0 && $b(queue0) == 1 && !$a(marked) && !$b(marked)
        && $a(delay0) < $b(delay0)}
} -result 1

test drr-1 {RR equalizes packets; equal DRR quanta equalize backlogged IP bytes} -body {
    pair 8
    expr {$a(rx0) == 250 && $b(rx0) == 250 && $a(tx1) > 0 && $b(bytes1) > 0
        && abs($a(tx1)-$a(tx2)) <= 1 && abs($a(bytes1)-$a(bytes2)) > 100000
        && abs($b(bytes1)-$b(bytes2)) <= 3000}
} -result 1

test starvation-1 {A queue rate cap restores service before traffic stops} -body {
    pair 9
    expr {!$a(tx1) && $b(tx1) > 0 && $b(shaped) > 0 && $b(tx0) < $a(tx0)}
} -result 1

test playlist-1 {Three flows use half-open windows and restart only after the full pass} -body {
    array set p $samples(playlist)
    list $p(starts) $p(sent0) $p(sent1) $p(sent2) $p(drain)
} -result {1@0,2@100,3@200,1@300,2@400,3@500 30 22 2 600000000}

test playlist-2 {Loop stops mid-pass without generating a packet at the cutoff} -body {
    array set p $samples(stop)
    list $p(starts) $p(sent0) $p(sent1) $p(sent2) $p(drain)
} -result {1@0,2@100,3@200,1@300,2@400 30 17 1 450000000}

test simultaneous-1 {Offsets and independent clocks apply within the same time window} -body {
    array set p $samples(overlap)
    list $p(starts) $p(sent0) $p(sent1) $p(sent2)
} -result {1@0,2@0,3@50 15 11 1}

test simultaneous-2 {Stop after the first packet at time zero drains only the visible source prefix} -body {
    array set p $samples(partial-start)
    list $p(sent0) $p(sent1) $p(sent2) $p(received) $p(lost)
} -result {1 0 0 1 0}

test route-1 {Expired TTL and non-unicast addresses are not queue losses} -body {
    array set p $samples(routes)
    list $p(received) $p(expired) $p(unrouted) $p(tail) $p(police)
} -result {1 1 1 0 0}

test fifo-1 {A 3000-byte waiting buffer holds two 1500-byte packets plus one in service} -body {
    array set p $samples(bytes)
    list $p(sent) $p(received) $p(peak) $p(tail)
} -result {10 3 2 7}

test ecn-1 {Early congestion marks ECT traffic; overflow never admits an extra packet} -body {
    array set p $samples(ecn)
    list $p(ce) $p(received) $p(peak) $p(tail)
} -result {1 3 2 7}

foreach {mode policing shaping} {00 0 0  01 0 1  10 1 0  11 1 1} {
    test switches-$mode "Independent ingress and egress controls: $mode" -body {
        array set p $samples(condition$mode)
        expr {($p(police)>0) == $policing && ($p(shaped)>0) == $shaping}
    } -result 1
}

set failures $::tcltest::numTests(Failed)
set skipped $::tcltest::numTests(Skipped)
::tcltest::cleanupTests
if {$failures || $skipped} {
    error "$failures failed, $skipped skipped"
}
