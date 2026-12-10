// Writer API against src/ (SPEC.md sections 5 and 6).
import { test } from 'node:test'
import * as api from '../../src/index.js'
import { writeSuite } from '../cases/write.cases.js'

writeSuite(api, test)
