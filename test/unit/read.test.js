// Reader API and combinators against src/ (SPEC.md sections 2 and 3).
import { test } from 'node:test'
import * as api from '../../src/index.js'
import { readSuite } from '../cases/read.cases.js'

readSuite(api, test)
